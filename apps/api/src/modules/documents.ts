import crypto from "node:crypto";
import path from "node:path";
import { Router, type Request } from "express";
import multer from "multer";
import { z } from "zod";
import { identityMock, sniffMime, storage } from "../integrations/index.js";
import { audit } from "../lib/audit.js";
import { can, customerScope } from "../lib/auth.js";
import { sha256 } from "../lib/crypto.js";
import { AppError, ah, conflict, notFound, parse } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { loadPolicy } from "./insurance.js";
import { loadClaim } from "./claims.js";
import { transition } from "./workflow.js";

export const documents = Router();
export const documentDownload = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const ALLOWED: Record<string, string[]> = { "application/pdf": [".pdf"], "image/png": [".png"], "image/jpeg": [".jpg", ".jpeg"] };
const CLAIM_KINDS = ["CLAIM_EVIDENCE", "ASSESSMENT_REPORT", "SUPPORTING"] as const;
const POLICY_KINDS = ["POLICY_DOCUMENT", "IDENTITY", "SUPPORTING"] as const;

function validateFile(req: Request) {
  const f = req.file;
  if (!f) throw new AppError(400, "FILE_REQUIRED", "A file is required (field 'file')");
  const real = sniffMime(f.buffer);
  const ext = path.extname(f.originalname).toLowerCase();
  if (!real || real !== f.mimetype || !ALLOWED[real].includes(ext)) throw new AppError(415, "UNSUPPORTED_FILE", "Only PDF, PNG or JPEG files whose content matches their type are accepted");
  // Store under a random key; the original name is kept only as sanitized metadata.
  return { f, real, safeName: path.basename(f.originalname).replace(/[^\w.-]/g, "_").slice(0, 120), key: `${new Date().getFullYear()}/${crypto.randomUUID()}${ext}` };
}

documents.post("/claims/:id/documents", can("document:upload"), upload.single("file"), ah(async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(CLAIM_KINDS).default("CLAIM_EVIDENCE") }), req.body);
  const claim = await loadClaim(req.params.id, req);
  if (kind === "ASSESSMENT_REPORT" && req.user!.role !== "CLAIMS_OFFICER") throw new AppError(403, "FORBIDDEN", "Only claims officers upload assessment reports");
  if (["CLOSED", "SETTLED"].includes(claim.status)) throw conflict("CLAIM_LOCKED", `Cannot add documents to a ${claim.status} claim`);
  const { f, real, safeName, key } = validateFile(req);
  await storage.put(key, f.buffer);
  const doc = await prisma.$transaction(async (tx) => {
    const d = await tx.document.create({ data: { kind, claimId: claim.id, uploadedById: req.user!.id, originalName: safeName, storageKey: key, mimeType: real, sizeBytes: f.size, sha256: sha256(f.buffer) } });
    if (claim.status === "DOCUMENTS_REQUIRED" && kind === "CLAIM_EVIDENCE") await transition(tx, claim.id, "SUBMITTED", req.user!.id, "evidence received");
    await audit(tx, req, "document.upload", "Document", d.id, { claimId: claim.id, kind, sha256: d.sha256 });
    return d;
  }).catch(async (e) => { await storage.remove(key); throw e; });
  res.status(201).json({ data: { id: doc.id, kind: doc.kind, originalName: doc.originalName, sizeBytes: doc.sizeBytes } });
}));

documents.post("/policies/:id/documents", can("document:upload"), upload.single("file"), ah(async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(POLICY_KINDS).default("SUPPORTING") }), req.body);
  const policy = await loadPolicy(req.params.id, req.user!);
  const { f, real, safeName, key } = validateFile(req);
  const verification = kind === "IDENTITY" ? identityMock.verify(real, f.size) : "NOT_APPLICABLE";
  await storage.put(key, f.buffer);
  const doc = await prisma.$transaction(async (tx) => {
    const d = await tx.document.create({ data: { kind, policyId: policy.id, uploadedById: req.user!.id, originalName: safeName, storageKey: key, mimeType: real, sizeBytes: f.size, sha256: sha256(f.buffer), verification } });
    if (kind === "IDENTITY") await tx.customer.update({ where: { id: policy.customerId }, data: { kycStatus: verification } });
    await audit(tx, req, "document.upload", "Document", d.id, { policyId: policy.id, kind, verification });
    return d;
  }).catch(async (e) => { await storage.remove(key); throw e; });
  res.status(201).json({ data: { id: doc.id, kind: doc.kind, verification: doc.verification } });
}));

/** Authorization for a document = authorization for its parent claim/policy (record-level scope). */
async function authorizeDocument(req: Request) {
  const scope = customerScope(req.user!);
  const doc = await prisma.document.findFirst({ where: { id: req.params.id, deletedAt: null, OR: [{ claim: { customer: scope } }, { policy: { customer: scope } }] } });
  if (!doc) {
    await audit(prisma, req, "document.access_denied", "Document", req.params.id);
    throw notFound("Document");
  }
  return doc;
}

documents.get("/documents/:id/url", can("document:read"), ah(async (req, res) => {
  const doc = await authorizeDocument(req);
  await audit(prisma, req, "document.url_issued", "Document", doc.id);
  res.json({ data: { url: storage.signUrl(doc.id), expiresInSeconds: 300 } });
}));

// Capability URL: no bearer token, but a short-lived HMAC signature only issued after authorization above.
documentDownload.get("/documents/download/:id", ah(async (req, res) => {
  const { exp, sig } = parse(z.object({ exp: z.string(), sig: z.string().regex(/^[0-9a-f]{64}$/) }), req.query);
  if (!storage.verifyUrl(req.params.id, exp, sig)) throw new AppError(403, "INVALID_SIGNATURE", "Download link invalid or expired");
  const doc = await prisma.document.findFirst({ where: { id: req.params.id, deletedAt: null } });
  if (!doc) throw notFound("Document");
  const buf = await storage.get(doc.storageKey);
  res.setHeader("Content-Type", doc.mimeType);
  res.setHeader("Content-Disposition", `attachment; filename="${doc.originalName}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buf);
}));

documents.delete("/documents/:id", can("document:delete"), ah(async (req, res) => {
  const doc = await authorizeDocument(req);
  // Retention: soft-delete hides the document; the file is kept until retainUntil for regulatory record-keeping.
  await prisma.$transaction(async (tx) => {
    await tx.document.update({ where: { id: doc.id }, data: { deletedAt: new Date(), retainUntil: new Date(Date.now() + 7 * 365 * 86400_000) } });
    await audit(tx, req, "document.delete", "Document", doc.id);
  });
  res.json({ data: { deleted: true } });
}));
