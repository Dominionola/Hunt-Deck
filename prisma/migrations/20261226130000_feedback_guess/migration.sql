-- AlterTable
ALTER TABLE "feedback_loop_cases"
ADD COLUMN "mailbox" TEXT,
ADD COLUMN "messageId" TEXT,
ADD COLUMN "threadId" TEXT,
ADD COLUMN "threadVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "feedback_loop_emails"
ADD COLUMN "mailbox" TEXT,
ADD COLUMN "messageId" TEXT,
ADD COLUMN "threadId" TEXT,
ADD COLUMN "rfcMessageId" TEXT;

-- AlterTable
ALTER TABLE "feedback_loop_state"
ADD COLUMN "approvalAt" TIMESTAMP(3),
ADD COLUMN "approvedBy" TEXT;

-- CreateTable
CREATE TABLE "feedback_loop_opt_outs" (
    "email" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_loop_opt_outs_pkey" PRIMARY KEY ("email")
);
