-- "Stäng av datorn" från admin (engångsbegäran) och när den lämnades till datorn
ALTER TABLE "Computer" ADD COLUMN "shutdownRequestedAt" TIMESTAMP(3);
ALTER TABLE "Computer" ADD COLUMN "shutdownRequestedBy" TEXT;
ALTER TABLE "Computer" ADD COLUMN "shutdownSentAt" TIMESTAMP(3);
