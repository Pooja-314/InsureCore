import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";

export const app = createApp();
export const api = () => request(app);
export const PASSWORD = "InsureCore@2026";
export const U = {
  asha: "asha.policyholder@demo.insurecore.test", rohan: "rohan.policyholder@demo.insurecore.test", meera: "meera.policyholder@demo.insurecore.test",
  agent: "vikram.agent@demo.insurecore.test", agent2: "neha.agent@demo.insurecore.test", uw: "arjun.underwriter@demo.insurecore.test",
  co: "kavya.claims@demo.insurecore.test", co2: "dev.claims@demo.insurecore.test", fo: "sara.finance@demo.insurecore.test", admin: "admin@demo.insurecore.test",
};
const cache = new Map<string, string>();
export async function token(email: string) {
  if (!cache.has(email)) {
    const r = await api().post("/api/v1/auth/login").send({ email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    cache.set(email, r.body.data.accessToken);
  }
  return `Bearer ${cache.get(email)}`;
}
export const as = async (email: string) => {
  const t = await token(email);
  return {
    get: (u: string) => api().get(u).set("authorization", t),
    post: (u: string, body: object = {}, headers: Record<string, string> = {}) => api().post(u).set("authorization", t).set(headers).send(body),
    put: (u: string, body: object = {}) => api().put(u).set("authorization", t).send(body),
    patch: (u: string, body: object = {}) => api().patch(u).set("authorization", t).send(body),
    delete: (u: string) => api().delete(u).set("authorization", t),
    upload: (u: string, buf: Buffer, name: string, mime: string, kind?: string) => {
      const r = api().post(u).set("authorization", t).attach("file", buf, { filename: name, contentType: mime });
      return kind ? r.field("kind", kind) : r;
    },
  };
};
export const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(2048, 32), Buffer.from("\n%%EOF")]);
export const ids = {
  policyOf: async (email: string, code: string) => (await prisma.policy.findFirstOrThrow({ where: { customer: { email }, product: { code }, status: "ACTIVE" } })).id,
};
export { prisma };
