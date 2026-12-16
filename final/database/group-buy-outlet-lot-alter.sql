-- Optional ALTER for existing Tooliano DBs that already have Gb* tables.
-- Safe to re-run: ignores duplicate column errors if applied manually one-by-one.

ALTER TABLE `GbProductSubmission`
  ADD COLUMN `isOutletLot` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `outletDefect` TEXT NULL,
  ADD COLUMN `outletKind` VARCHAR(64) NULL,
  ADD COLUMN `stampMethod` VARCHAR(128) NULL,
  ADD COLUMN `warrantyMonths` INTEGER NULL,
  ADD COLUMN `maxQtyPerOrder` INTEGER NOT NULL DEFAULT 3;

ALTER TABLE `GbProductSubmission`
  ADD INDEX `GbProductSubmission_isOutletLot_publishedOnStore_idx`(`isOutletLot`, `publishedOnStore`);

ALTER TABLE `GbGroupBuyOrder`
  ADD COLUMN `orderNote` TEXT NULL;
