-- Safe ALTER: shipping fields on GbGroupBuyOrder for deposit → admin ToolianoOrder flow.
-- Re-run: ignore duplicate column / index errors.

ALTER TABLE `GbGroupBuyOrder`
  ADD COLUMN `customerName` VARCHAR(191) NULL,
  ADD COLUMN `phone` VARCHAR(32) NULL,
  ADD COLUMN `governorate` VARCHAR(128) NULL,
  ADD COLUMN `area` VARCHAR(128) NULL,
  ADD COLUMN `address` TEXT NULL,
  ADD COLUMN `customerNote` TEXT NULL,
  ADD COLUMN `toolianoOrderId` INT NULL;

ALTER TABLE `GbGroupBuyOrder`
  ADD INDEX `GbGroupBuyOrder_toolianoOrderId_idx`(`toolianoOrderId`);
