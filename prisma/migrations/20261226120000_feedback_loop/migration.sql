-- CreateEnum
CREATE TYPE "FeedbackLoopEventKind" AS ENUM ('CLICK', 'ERROR', 'CANCEL', 'START', 'FINISH');

-- CreateEnum
CREATE TYPE "FeedbackLoopStage" AS ENUM ('FLAGGED', 'EMAILED', 'CORRECTED', 'FIX_PROPOSED', 'RELEASED', 'NOTIFIED', 'CLOSED');

-- CreateTable
CREATE TABLE "feedback_loop_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'app',
    "signedInId" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "kind" "FeedbackLoopEventKind" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appVersion" TEXT NOT NULL DEFAULT 'unknown',
    "success" BOOLEAN,
    "expectedCount" INTEGER,
    "actualCount" INTEGER,
    "subjectId" TEXT,
    "metadata" JSONB,
    "caseId" TEXT,

    CONSTRAINT "feedback_loop_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_cases" (
    "id" TEXT NOT NULL,
    "signedInId" TEXT NOT NULL,
    "userId" TEXT,
    "verifiedEmail" TEXT,
    "identityStatus" TEXT NOT NULL DEFAULT 'unmatched',
    "step" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "subjectId" TEXT,
    "stage" "FeedbackLoopStage" NOT NULL DEFAULT 'FLAGGED',
    "holdReason" TEXT,
    "reason" TEXT NOT NULL,
    "expectedResult" TEXT,
    "actualResult" TEXT,
    "expectedCount" INTEGER,
    "actualCount" INTEGER,
    "appVersion" TEXT,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "firstSignalAt" TIMESTAMP(3) NOT NULL,
    "lastSignalAt" TIMESTAMP(3) NOT NULL,
    "flaggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "verifiedState" TEXT,
    "emailedAt" TIMESTAMP(3),
    "correctedAt" TIMESTAMP(3),
    "correctionText" TEXT,
    "fixProposedAt" TIMESTAMP(3),
    "fixProposalRef" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releaseVersion" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedback_loop_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_transitions" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "fromStage" "FeedbackLoopStage",
    "toStage" "FeedbackLoopStage" NOT NULL,
    "reason" TEXT,
    "actor" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_loop_transitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_emails" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "to" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'suppressed_test',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "feedback_loop_emails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_state" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "mode" TEXT NOT NULL DEFAULT 'test',
    "lastCheckAt" TIMESTAMP(3),
    "nextCheckAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "watermark" TIMESTAMP(3),
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastAlertAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedback_loop_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_alerts" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_loop_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feedback_loop_events_eventId_key" ON "feedback_loop_events"("eventId");

-- CreateIndex
CREATE INDEX "feedback_loop_events_signedInId_step_attemptId_idx" ON "feedback_loop_events"("signedInId", "step", "attemptId");

-- CreateIndex
CREATE INDEX "feedback_loop_events_occurredAt_idx" ON "feedback_loop_events"("occurredAt");

-- CreateIndex
CREATE INDEX "feedback_loop_events_receivedAt_idx" ON "feedback_loop_events"("receivedAt");

-- CreateIndex
CREATE INDEX "feedback_loop_cases_stage_updatedAt_idx" ON "feedback_loop_cases"("stage", "updatedAt");

-- CreateIndex
CREATE INDEX "feedback_loop_cases_userId_idx" ON "feedback_loop_cases"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "feedback_loop_cases_signedInId_step_attemptId_key" ON "feedback_loop_cases"("signedInId", "step", "attemptId");

-- CreateIndex
CREATE INDEX "feedback_loop_transitions_caseId_createdAt_idx" ON "feedback_loop_transitions"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "feedback_loop_emails_caseId_idx" ON "feedback_loop_emails"("caseId");

-- CreateIndex
CREATE INDEX "feedback_loop_emails_status_idx" ON "feedback_loop_emails"("status");

-- CreateIndex
CREATE INDEX "feedback_loop_alerts_createdAt_idx" ON "feedback_loop_alerts"("createdAt");

-- AddForeignKey
ALTER TABLE "feedback_loop_events" ADD CONSTRAINT "feedback_loop_events_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "feedback_loop_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_loop_cases" ADD CONSTRAINT "feedback_loop_cases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_loop_transitions" ADD CONSTRAINT "feedback_loop_transitions_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "feedback_loop_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_loop_emails" ADD CONSTRAINT "feedback_loop_emails_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "feedback_loop_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
