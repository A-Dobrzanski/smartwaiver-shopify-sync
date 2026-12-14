-- CreateTable
CREATE TABLE `Waiver` (
    `id` VARCHAR(191) NOT NULL,
    `shopifyOrderGid` VARCHAR(191) NOT NULL,
    `shopifyOrderNumericId` VARCHAR(191) NULL,
    `shopifyCustomerGid` VARCHAR(191) NULL,
    `externalId` VARCHAR(191) NOT NULL,
    `smartwaiverId` VARCHAR(191) NULL,
    `prefillId` VARCHAR(191) NULL,
    `templateId` VARCHAR(191) NOT NULL,
    `prefillUrl` TEXT NULL,
    `status` ENUM('PENDING', 'SIGNED', 'ERROR') NOT NULL DEFAULT 'PENDING',
    `signedAt` DATETIME(3) NULL,
    `expirationDate` DATETIME(3) NULL,
    `lastWebhookEvent` VARCHAR(191) NULL,
    `errorMessage` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Waiver_shopifyOrderGid_key`(`shopifyOrderGid`),
    UNIQUE INDEX `Waiver_externalId_key`(`externalId`),
    UNIQUE INDEX `Waiver_smartwaiverId_key`(`smartwaiverId`),
    INDEX `Waiver_shopifyCustomerGid_idx`(`shopifyCustomerGid`),
    INDEX `Waiver_smartwaiverId_idx`(`smartwaiverId`),
    INDEX `Waiver_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

