-- Add the nullable column without rebuilding the credential table or its triggers.
ALTER TABLE `api_credentials`
ADD COLUMN `last_used_at` INTEGER CONSTRAINT "credential_last_used"
CHECK (`last_used_at` IS NULL OR (
    typeof(`last_used_at`) = 'integer' AND `last_used_at` BETWEEN 0 AND 8640000000000000
));
