-- Safe to re-run: runtime ensure also adds these columns if missing.

ALTER TABLE `GbProductSubmission`
  ADD COLUMN `warrantyPeriod` VARCHAR(191) NULL,
  ADD COLUMN `warrantyType` VARCHAR(191) NULL,
  ADD COLUMN `defectNature` VARCHAR(32) NULL;
