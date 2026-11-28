ALTER TABLE "payments" ADD COLUMN "receipt_file" text;--> statement-breakpoint
ALTER TABLE "return_requests" ADD COLUMN "refund_receipt_file" text;