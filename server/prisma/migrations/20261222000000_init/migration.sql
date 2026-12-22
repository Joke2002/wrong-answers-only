-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('ky', 'ru', 'en');

-- CreateEnum
CREATE TYPE "GameMode" AS ENUM ('CLASSIC', 'ALIEN', 'ROBOT', 'VILLAIN', 'NO_CONTEXT', 'DOUBLE_TROUBLE', 'SPEED', 'SECRET_RULE');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('WAITING_FOR_PLAYERS', 'READY', 'QUESTION_REVEAL', 'ANSWER_SUBMISSION', 'ANSWER_REVEAL', 'VOTING', 'RESULTS', 'NEXT_ROUND', 'GAME_FINISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ChaosEventType" AS ENUM ('DOUBLE_POINTS', 'WORD_RESTRICTION', 'BACKWARDS', 'NO_ENGLISH', 'ONE_WORD', 'SECRET_DUO', 'CHAOS_BONUS');

-- CreateEnum
CREATE TYPE "AchievementType" AS ENUM ('FUNNIEST_PLAYER', 'MOST_CREATIVE', 'MOST_UNEXPECTED', 'COMEDY_MASTER', 'CROWD_FAVORITE', 'MOST_CONSISTENT');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "nickname" VARCHAR(16) NOT NULL,
    "avatar" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameRoom" (
    "id" TEXT NOT NULL,
    "roomCode" CHAR(6) NOT NULL,
    "hostId" TEXT,
    "status" "RoomStatus" NOT NULL DEFAULT 'WAITING_FOR_PLAYERS',
    "language" "Language" NOT NULL,
    "gameMode" "GameMode" NOT NULL,
    "currentRound" INTEGER NOT NULL DEFAULT 0,
    "totalRounds" INTEGER NOT NULL,
    "maxPlayers" INTEGER NOT NULL DEFAULT 20,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomPlayer" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionTokenHash" CHAR(64) NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "isReady" BOOLEAN NOT NULL DEFAULT false,
    "isConnected" BOOLEAN NOT NULL DEFAULT true,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL,
    "groupKey" VARCHAR(64) NOT NULL,
    "text" VARCHAR(240) NOT NULL,
    "language" "Language" NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "difficulty" INTEGER NOT NULL DEFAULT 1,
    "modes" "GameMode"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameRound" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "questionId" TEXT,
    "gameNumber" INTEGER NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "status" "RoomStatus" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "GameRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Answer" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL DEFAULT 0,
    "text" VARCHAR(200) NOT NULL,
    "anonymousDisplayId" VARCHAR(4),
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Answer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vote" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "voterId" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Vote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChaosEvent" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "eventType" "ChaosEventType" NOT NULL,
    "eventData" JSONB NOT NULL,

    CONSTRAINT "ChaosEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Achievement" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "gameNumber" INTEGER NOT NULL,
    "type" "AchievementType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GameRoom_roomCode_key" ON "GameRoom"("roomCode");

-- CreateIndex
CREATE UNIQUE INDEX "GameRoom_hostId_key" ON "GameRoom"("hostId");

-- CreateIndex
CREATE INDEX "GameRoom_expiresAt_idx" ON "GameRoom"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RoomPlayer_sessionTokenHash_key" ON "RoomPlayer"("sessionTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "RoomPlayer_roomId_userId_key" ON "RoomPlayer"("roomId", "userId");

-- CreateIndex
CREATE INDEX "Question_language_isActive_category_idx" ON "Question"("language", "isActive", "category");

-- CreateIndex
CREATE UNIQUE INDEX "Question_groupKey_language_key" ON "Question"("groupKey", "language");

-- CreateIndex
CREATE INDEX "GameRound_questionId_idx" ON "GameRound"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "GameRound_roomId_gameNumber_roundNumber_key" ON "GameRound"("roomId", "gameNumber", "roundNumber");

-- CreateIndex
CREATE INDEX "Answer_playerId_idx" ON "Answer"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "Answer_roundId_playerId_slot_key" ON "Answer"("roundId", "playerId", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "Answer_id_roundId_key" ON "Answer"("id", "roundId");

-- CreateIndex
CREATE INDEX "Vote_answerId_idx" ON "Vote"("answerId");

-- CreateIndex
CREATE INDEX "Vote_voterId_idx" ON "Vote"("voterId");

-- CreateIndex
CREATE UNIQUE INDEX "Vote_roundId_voterId_key" ON "Vote"("roundId", "voterId");

-- CreateIndex
CREATE UNIQUE INDEX "ChaosEvent_roundId_key" ON "ChaosEvent"("roundId");

-- CreateIndex
CREATE INDEX "Achievement_playerId_idx" ON "Achievement"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "Achievement_roomId_gameNumber_playerId_type_key" ON "Achievement"("roomId", "gameNumber", "playerId", "type");

-- AddForeignKey
ALTER TABLE "GameRoom" ADD CONSTRAINT "GameRoom_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "RoomPlayer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomPlayer" ADD CONSTRAINT "RoomPlayer_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomPlayer" ADD CONSTRAINT "RoomPlayer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameRound" ADD CONSTRAINT "GameRound_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameRound" ADD CONSTRAINT "GameRound_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Answer" ADD CONSTRAINT "Answer_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "GameRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Answer" ADD CONSTRAINT "Answer_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "RoomPlayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "GameRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "RoomPlayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_answerId_roundId_fkey" FOREIGN KEY ("answerId", "roundId") REFERENCES "Answer"("id", "roundId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChaosEvent" ADD CONSTRAINT "ChaosEvent_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "GameRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Achievement" ADD CONSTRAINT "Achievement_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "RoomPlayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Achievement" ADD CONSTRAINT "Achievement_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

