import { PrismaPg } from "@prisma/adapter-pg";
import { config } from "../config.js";
import { PrismaClient } from "../generated/prisma/client.js";

export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL }) });
export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
export { Prisma } from "../generated/prisma/client.js";
export * from "../generated/prisma/enums.js";
