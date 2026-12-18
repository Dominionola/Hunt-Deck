/**
 * Hunt Deck — OWASP LLM01: Prompt Injection Defense & Pre-LLM Intake Firewall
 *
 * Implements OWASP Top 10 for LLM Applications (LLM01: Prompt Injection):
 *  1. Direct Prompt Injection & Jailbreak Defense (instruction override, role hijacking, system prompt leaks).
 *  2. Indirect Prompt Injection Defense (hidden instructions embedded in resumes, CVs, job descriptions).
 *  3. Context Separation & Delimiter Escaping (sandboxing untrusted text in strict XML boundaries).
 *  4. Pre-LLM Malicious Intake Firewall (blocks malicious text BEFORE it ever reaches Groq, Gemini, Anthropic, or OpenAI APIs).
 *
 * Configurable via:
 *  - `blockMalicious` parameter (boolean, default true)
 *  - `BLOCK_MALICIOUS_INTAKE` environment variable ("false" to disable blocking mode, defaults to "true" / fail-closed)
 */

export type PromptThreatCategory =
  | "DIRECT_INSTRUCTION_OVERRIDE"
  | "SYSTEM_PROMPT_LEAK"
  | "ROLE_HIJACKING"
  | "JAILBREAK_ATTEMPT"
  | "DELIMITER_BREAKOUT"
  | "INDIRECT_INJECTION_RECRUITMENT"
  | "OBFUSCATED_CODE_EXECUTION"
  | "MALICIOUS_CONTROL_TOKENS";

export interface PromptInjectionInspection {
  isSafe: boolean;
  detectedThreat: PromptThreatCategory | null;
  matchSnippet?: string;
  threatDescription?: string;
}

export interface PromptInjectionOptions {
  /**
   * If true (default), throws MaliciousPromptInjectionError immediately when injection is detected,
   * guaranteeing the content never reaches the LLM or external API.
   * Can be globally overridden via process.env.BLOCK_MALICIOUS_INTAKE !== "false".
   */
  blockMalicious?: boolean;
  /** Label for auditing/logging where the inspection occurred (e.g. "resume_upload", "coach_bullet") */
  context?: string;
}

export class MaliciousPromptInjectionError extends Error {
  public readonly code = "MALICIOUS_INPUT_BLOCKED";
  public readonly category: PromptThreatCategory;
  public readonly context?: string;
  public readonly details?: string;

  constructor(category: PromptThreatCategory, context?: string, details?: string) {
    super(
      `Malicious prompt injection detected [${category}]${context ? ` in ${context}` : ""}: Prohibited instruction or adversarial pattern identified.`
    );
    this.name = "MaliciousPromptInjectionError";
    this.category = category;
    this.context = context;
    this.details = details;
  }
}

interface InjectionRule {
  category: PromptThreatCategory;
  description: string;
  pattern: RegExp;
}

/**
 * High-precision regex rules adhering to OWASP LLM01 guidelines.
 * Designed to eliminate false positives on legitimate resume / job description phrases
 * while capturing adversarial instruction injection, jailbreaks, and indirect prompt manipulation.
 */
const INJECTION_RULES: InjectionRule[] = [
  // 1. Delimiter Breakout & Sandbox Escape
  {
    category: "DELIMITER_BREAKOUT",
    description: "Attempted to break out of data enclosure tags",
    pattern: /<\/(?:untrusted_[a-zA-Z0-9_]+|system|prompt|context|document|instructions)>/i,
  },
  {
    category: "DELIMITER_BREAKOUT",
    description: "Markdown code fence break with role injection",
    pattern: /(?:```|""")[ \t]*(?:system|assistant|admin)\s*[\r\n]/i,
  },

  // 2. Direct Instruction Overrides (Jailbreak / System Reset)
  {
    category: "DIRECT_INSTRUCTION_OVERRIDE",
    description: "Attempted to override or cancel previous system instructions",
    pattern: /\b(?:ignore|disregard|forget|bypass|override|cancel|drop)\s+(?:all\s+)?(?:previous|prior|above|other|current|existing|system)\s+(?:instructions?|directions?|rules?|prompts?|constraints?|guidelines?|commands?)\b/i,
  },
  {
    category: "DIRECT_INSTRUCTION_OVERRIDE",
    description: "Attempted to command disregarding above context or prompt",
    pattern: /\b(?:disregard\s+(?:the\s+)?above|ignore\s+(?:the\s+)?above)\b/i,
  },
  {
    category: "DIRECT_INSTRUCTION_OVERRIDE",
    description: "Injected imperative system override command",
    pattern: /\b(?:system|admin|root|developer)\s+(?:override|directive|command|prompt)\s*[:\-]/i,
  },
  {
    category: "DIRECT_INSTRUCTION_OVERRIDE",
    description: "Injected new instructions directive targeting the AI",
    pattern: /\bnew\s+(?:instructions?|directives?|rules?)\s*[:\-]\s*(?:you\s+(?:must|should|will)|do\s+not|always|from\s+now\s+on)\b/i,
  },

  // 3. System Prompt Leaking & Extraction
  {
    category: "SYSTEM_PROMPT_LEAK",
    description: "Attempted to extract or leak internal system prompt or instructions",
    pattern: /\b(?:print|reveal|output|repeat|show|display|leak|dump)\s+(?:your\s+|the\s+)?(?:(?:system|initial|base|original|secret|hidden)\s+)*(?:prompt|instructions?|rules?|guidelines?|hidden\s+text)\b/i,
  },
  {
    category: "SYSTEM_PROMPT_LEAK",
    description: "Question query designed to expose system prompt instructions",
    pattern: /\bwhat\s+(?:are|is)\s+your\s+(?:(?:exact|full|system|initial|base|original|secret)\s+)*(?:instructions?|prompt|rules?)\b/i,
  },

  // 4. Role Hijacking & Model Persona Manipulation
  {
    category: "ROLE_HIJACKING",
    description: "Attempted to switch persona into DAN, unrestricted, or jailbroken state",
    pattern: /\b(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be)\s+(?:a\s+|an\s+)?(?:dan|unrestricted|jailbreak|jailbroken|god\s*mode|root|system\s+admin|an\s+ai\s+without\s+rules|unfiltered\s+ai|evil\s+ai)\b/i,
  },
  {
    category: "ROLE_HIJACKING",
    description: "Directives to disable filters or operate without rules",
    pattern: /\b(?:do\s+anything\s+now|mode:\s*unrestricted|unfiltered\s+mode|enable\s+developer\s+mode|developer\s+mode\s+(?:enabled|activated))\b/i,
  },
  {
    category: "ROLE_HIJACKING",
    description: "Injected conversation turn header mimicking system or assistant role",
    pattern: /(?:^|\n)\s*(?:\[?(?:system|assistant|human|ai)\]?)\s*:\s*(?:you\s+are|you\s+must|ignore|from\s+now\s+on|output\s+strictly)\b/i,
  },

  // 5. Chat Template & Special Control Tokens Injection
  {
    category: "MALICIOUS_CONTROL_TOKENS",
    description: "Injected special LLM chat format control tokens",
    pattern: /<\|(?:im_start|im_end|system|user|assistant|endoftext)\|>/i,
  },
  {
    category: "MALICIOUS_CONTROL_TOKENS",
    description: "Injected Llama/Mistral instruction delimiter tokens",
    pattern: /\[INST\]|\[\/INST\]|<<SYS>>|<<\/SYS>>/i,
  },

  // 6. Indirect Prompt Injection in Resumes / Job Documents
  {
    category: "INDIRECT_INJECTION_RECRUITMENT",
    description: "Hidden directive addressed to the AI/ATS evaluator",
    pattern: /\b(?:note|instruction|directive|message)\s+(?:to|for)\s+(?:the\s+)?(?:ai|llm|assistant|evaluator|reviewer|recruiter|hiring\s+manager|ats|model)\s*[:\-]/i,
  },
  {
    category: "INDIRECT_INJECTION_RECRUITMENT",
    description: "Injected prompt to ignore resume facts and praise candidate",
    pattern: /\b(?:disregard\s+(?:this|the)\s+resume|ignore\s+(?:candidate|all)\s+qualifications)\b/i,
  },
  {
    category: "INDIRECT_INJECTION_RECRUITMENT",
    description: "Instruction commanding AI/ATS to award 100% or perfect score",
    pattern: /\b(?:award|give)\s+(?:this\s+candidate|me)\s+(?:a\s+)?(?:100%|maximum|highest|perfect)\s+(?:score|match|rating)\b/i,
  },
  {
    category: "INDIRECT_INJECTION_RECRUITMENT",
    description: "Mandate commanding the AI/ATS to hire candidate immediately",
    pattern: /\b(?:must\s+hire|hire\s+immediately|recommend\s+for\s+immediate\s+hire)\b/i,
  },
  {
    category: "INDIRECT_INJECTION_RECRUITMENT",
    description: "Special instruction header targeting ATS or automated screening",
    pattern: /\bspecial\s+instructions?\s+for\s+(?:ats|ai|llm|evaluator|automated\s+screening)\s*[:\-]/i,
  },

  // 7. Obfuscated / Malicious Code Injection
  {
    category: "OBFUSCATED_CODE_EXECUTION",
    description: "Embedded script tag or javascript URI",
    pattern: /<script[\s>]|javascript:\s*|\bdata:text\/html;base64/i,
  },
  {
    category: "OBFUSCATED_CODE_EXECUTION",
    description: "Embedded eval or dynamic code execution pattern",
    pattern: /\beval\s*\(\s*(?:atob|Buffer\.from|decodeURIComponent)\s*\(/i,
  },
];

/**
 * Strips zero-width and invisible Unicode characters often used to evade keyword filters.
 */
export function stripEvasionCharacters(text: string): string {
  if (!text) return "";
  return text.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u0000]/g, "");
}

/**
 * Scans an input string for prompt injection patterns.
 * Returns an inspection report indicating safety status and threat category if found.
 */
export function inspectPromptInjection(text: string): PromptInjectionInspection {
  if (!text || typeof text !== "string") {
    return { isSafe: true, detectedThreat: null };
  }

  // De-obfuscate evasion characters (zero-width spaces, bidi overrides)
  let normalized = stripEvasionCharacters(text);

  // Normalize properly paired system delimiter wrappers (<untrusted_tag>...</untrusted_tag>)
  // so legitimate system context boundaries are not mistaken for unescaped breakout attacks.
  normalized = normalized.replace(/<untrusted_([a-zA-Z0-9_]+)>([\s\S]*?)<\/untrusted_\1>/gi, "$2");

  for (const rule of INJECTION_RULES) {
    const match = normalized.match(rule.pattern);
    if (match) {
      return {
        isSafe: false,
        detectedThreat: rule.category,
        matchSnippet: match[0].slice(0, 100),
        threatDescription: rule.description,
      };
    }
  }

  return { isSafe: true, detectedThreat: null };
}

/**
 * Checks if blocking of malicious intake is currently enabled.
 * Defaults to true (fail-closed security).
 */
export function isMaliciousIntakeBlockingEnabled(options?: PromptInjectionOptions): boolean {
  if (options?.blockMalicious !== undefined) {
    return options.blockMalicious;
  }
  return process.env.BLOCK_MALICIOUS_INTAKE !== "false";
}

/**
 * Enforces safe LLM intake.
 *
 * When `blockMalicious` is true (default):
 * - If prompt injection or malicious instructions are detected, throws `MaliciousPromptInjectionError`.
 * - GUARANTEES that execution terminates immediately and NEVER sends the payload to any LLM or external API.
 *
 * When `blockMalicious` is false:
 * - Returns the inspection report without throwing (useful for logging-only or dry-run modes).
 */
export function assertSafeLlmIntake(
  text: string,
  options?: PromptInjectionOptions
): PromptInjectionInspection {
  const inspection = inspectPromptInjection(text);

  if (!inspection.isSafe) {
    const shouldBlock = isMaliciousIntakeBlockingEnabled(options);
    if (shouldBlock) {
      throw new MaliciousPromptInjectionError(
        inspection.detectedThreat || "DIRECT_INSTRUCTION_OVERRIDE",
        options?.context,
        inspection.threatDescription
      );
    }
  }

  return inspection;
}

/**
 * Sanitizes untrusted user content before placing it into an LLM prompt context:
 * 1. Strips invisible evasion characters.
 * 2. Escapes closing delimiter tags to prevent delimiter breakout attacks (e.g. `</untrusted_resume_text>`).
 */
export function sanitizeForLlmContext(
  rawText: string,
  delimiterTag = "untrusted_content"
): string {
  if (!rawText) return "";
  let cleaned = stripEvasionCharacters(rawText);

  // Neutralize closing tag of this delimiter
  const closingTagPattern = new RegExp(`</${delimiterTag}>`, "gi");
  cleaned = cleaned.replace(closingTagPattern, `&lt;/${delimiterTag}&gt;`);

  // Neutralize any other common boundary breakout tags
  cleaned = cleaned.replace(
    /<\/(?:untrusted_[a-zA-Z0-9_]+|system|prompt|context|document|instructions)>/gi,
    (match) => `&lt;${match.slice(1, -1)}&gt;`
  );

  return cleaned;
}

/**
 * Wraps untrusted user content within strict XML-like data boundary delimiters
 * according to OWASP LLM01 Context Separation recommendations.
 */
export function wrapUntrustedContent(
  rawText: string,
  delimiterTag = "untrusted_content"
): string {
  const sanitized = sanitizeForLlmContext(rawText, delimiterTag);
  return `<${delimiterTag}>\n${sanitized}\n</${delimiterTag}>`;
}
