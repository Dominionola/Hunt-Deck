-- AlterTable
ALTER TABLE "feedback_loop_cases"
ADD COLUMN "fixNoticeMailbox" TEXT,
ADD COLUMN "fixNoticeMessageId" TEXT,
ADD COLUMN "fixNoticeThreadId" TEXT,
ADD COLUMN "fixNoticeAt" TIMESTAMP(3),
ADD COLUMN "fixNoticeRelease" TEXT,
ADD COLUMN "reopenedAt" TIMESTAMP(3),
ADD COLUMN "reopenCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "feedback_loop_release_proofs" (
    "id" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "releaseVersion" TEXT NOT NULL,
    "fixProposalRef" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "method" TEXT NOT NULL DEFAULT 'live_action',
    "evidence" TEXT,
    "testAccount" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_loop_release_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_notices" (
    "id" TEXT NOT NULL,
    "personKey" TEXT NOT NULL,
    "issueKey" TEXT NOT NULL,
    "releaseVersion" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "to" TEXT,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "mailbox" TEXT,
    "messageId" TEXT,
    "threadId" TEXT,
    "rfcMessageId" TEXT,
    "inOriginalThread" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "feedback_loop_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_loop_replies" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "fromEmail" TEXT,
    "body" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "releaseVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_loop_replies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feedback_loop_release_proofs_step_releaseVersion_fixProposal_key" ON "feedback_loop_release_proofs"("step", "releaseVersion", "fixProposalRef");

-- CreateIndex
CREATE INDEX "feedback_loop_release_proofs_step_releaseVersion_idx" ON "feedback_loop_release_proofs"("step", "releaseVersion");

-- CreateIndex
CREATE UNIQUE INDEX "feedback_loop_notices_personKey_issueKey_releaseVersion_key" ON "feedback_loop_notices"("personKey", "issueKey", "releaseVersion");

-- CreateIndex
CREATE INDEX "feedback_loop_notices_caseId_idx" ON "feedback_loop_notices"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "feedback_loop_replies_caseId_messageId_key" ON "feedback_loop_replies"("caseId", "messageId");

-- CreateIndex
CREATE INDEX "feedback_loop_replies_caseId_idx" ON "feedback_loop_replies"("caseId");
