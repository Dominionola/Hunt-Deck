import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import { normalizeMissingResumeFields } from "@/lib/validations/resumeExtraction";
import {
  EXTRACTION_SYSTEM_PROMPT,
  extractResumeEntitiesWithGroq,
  type GroqExtractionResult,
} from "./groqExtractor";
import { callStructuredJsonWithFailover } from "./geminiWriter";
import {
  assertSafeLlmIntake,
  sanitizeForLlmContext,
  type PromptInjectionOptions,
} from "@/lib/security/promptInjection";

export interface ResumeExtractionEnvelope {
  data: ResumeParsedData;
  provider: string;
  model: string;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}


export async function extractResumeEntities(
  rawResumeText: string,
  options?: PromptInjectionOptions
): Promise<ResumeParsedData> {
  return (await extractResumeEntitiesDetailed(rawResumeText, options)).data;
}

export async function extractResumeEntitiesDetailed(
  rawResumeText: string,
  options?: PromptInjectionOptions
): Promise<ResumeExtractionEnvelope> {
  // Pre-LLM Guard: verify safe intake & block malicious prompts before reaching any provider API
  assertSafeLlmIntake(rawResumeText, {
    blockMalicious: options?.blockMalicious,
    context: "resume_extraction",
  });

  if (process.env.GROQ_API_KEY) {
    try {
      const result: GroqExtractionResult = await extractResumeEntitiesWithGroq(rawResumeText, options);
      return { data: result.data, provider: result.provider, model: result.model, tokenUsage: result.tokenUsage };
    } catch (groqError) {
      // Fail over to paid Gemini/Anthropic only when Groq was configured and failed or opened its circuit.
      if (process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY) {
        const sanitizedResume = sanitizeForLlmContext(
          rawResumeText.slice(0, 15000),
          "untrusted_resume_text"
        );
        const result = await callStructuredJsonWithFailover({
          systemPrompt: EXTRACTION_SYSTEM_PROMPT,
          prompt: `Extract structured resume data from this text:\n\n<untrusted_resume_text>\n${sanitizedResume}\n</untrusted_resume_text>`,
          schema: resumeParsedDataSchema,
          preprocess: normalizeMissingResumeFields,
          temperature: 0.1,
          timeoutMs: 20_000,
          blockMaliciousIntake: options?.blockMalicious,
        });
        return {
          data: result.data,
          provider: result.provider,
          model: result.model,
          tokenUsage: result.tokenUsage,
        };
      }
      throw groqError;
    }
  }

  // Only allow legacy OpenAI if explicitly approved via configuration
  if (process.env.ALLOW_LEGACY_OPENAI_FALLBACK === "true" && process.env.OPENAI_API_KEY) {
    const OpenAI = (await import("openai")).default;
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 20_000 });
    const sanitizedResume = sanitizeForLlmContext(
      rawResumeText.slice(0, 24000),
      "untrusted_resume_text"
    );
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${EXTRACTION_SYSTEM_PROMPT}\nOutput strictly JSON matching the candidate resume schema.`,
        },
        {
          role: "user",
          content: `Extract all resume entities from this resume text:\n\n<untrusted_resume_text>\n${sanitizedResume}\n</untrusted_resume_text>`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const parsedData = resumeParsedDataSchema.parse(JSON.parse(content));

    return {
      data: parsedData,
      provider: "openai",
      model: "gpt-4o-mini",
      tokenUsage: {
        promptTokens: response.usage?.prompt_tokens ?? 0,
        completionTokens: response.usage?.completion_tokens ?? 0,
        totalTokens: response.usage?.total_tokens ?? 0,
      },
    };
  }
  throw new Error("Resume extraction is not configured. Set GROQ_API_KEY.");
}
