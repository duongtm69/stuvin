/*
  Warnings:

  - Added the required column `organizationId` to the `rooms` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InstructorStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LocationStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SpotLayoutStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SpotStatus" AS ENUM ('ACTIVE', 'UNAVAILABLE');

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "code" TEXT,
ADD COLUMN     "status" "LocationStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "timezone" TEXT;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "country" TEXT NOT NULL DEFAULT 'VN',
ADD COLUMN     "dateFormat" TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
ADD COLUMN     "terminologyPreset" TEXT NOT NULL DEFAULT 'fitness_studio',
ADD COLUMN     "timeFormat" TEXT NOT NULL DEFAULT '24h';

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "code" TEXT,
ADD COLUMN     "organizationId" TEXT NOT NULL,
ADD COLUMN     "status" "RoomStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "avatarUrl" TEXT,
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "employmentStartDate" TIMESTAMP(3),
    "employmentEndDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instructor_profiles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "staffProfileId" TEXT,
    "userId" TEXT,
    "legacyTeacherId" TEXT,
    "fullName" TEXT NOT NULL,
    "bio" TEXT,
    "specialties" TEXT[],
    "status" "InstructorStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "instructor_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spot_layouts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "SpotLayoutStatus" NOT NULL DEFAULT 'ACTIVE',
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "spot_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spots" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "spotLayoutId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "ordering" INTEGER NOT NULL,
    "metadata" JSONB,
    "status" "SpotStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "spots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_profiles_organizationId_idx" ON "staff_profiles"("organizationId");

-- CreateIndex
CREATE INDEX "staff_profiles_userId_idx" ON "staff_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "instructor_profiles_staffProfileId_key" ON "instructor_profiles"("staffProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "instructor_profiles_legacyTeacherId_key" ON "instructor_profiles"("legacyTeacherId");

-- CreateIndex
CREATE INDEX "instructor_profiles_organizationId_idx" ON "instructor_profiles"("organizationId");

-- CreateIndex
CREATE INDEX "instructor_profiles_userId_idx" ON "instructor_profiles"("userId");

-- CreateIndex
CREATE INDEX "spot_layouts_organizationId_idx" ON "spot_layouts"("organizationId");

-- CreateIndex
CREATE INDEX "spot_layouts_roomId_idx" ON "spot_layouts"("roomId");

-- CreateIndex
CREATE INDEX "spots_organizationId_idx" ON "spots"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "spots_spotLayoutId_label_key" ON "spots"("spotLayoutId", "label");

-- CreateIndex
CREATE INDEX "rooms_organizationId_idx" ON "rooms"("organizationId");

-- AddForeignKey
ALTER TABLE "instructor_profiles" ADD CONSTRAINT "instructor_profiles_staffProfileId_fkey" FOREIGN KEY ("staffProfileId") REFERENCES "staff_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spot_layouts" ADD CONSTRAINT "spot_layouts_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spots" ADD CONSTRAINT "spots_spotLayoutId_fkey" FOREIGN KEY ("spotLayoutId") REFERENCES "spot_layouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
