import crypto from "crypto";

export function sha256Hex(value: string | Buffer): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function createHmacSignature(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyHmacSignature(payload: string, secret: string, providedHex: string): boolean {
  const expected = createHmacSignature(payload, secret);
  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(providedHex, "hex");
  if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export interface SignedTokenClaims {
  sub: string;
  resource: string;
  exp: number;
}

export function createSignedToken(claims: SignedTokenClaims, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = createHmacSignature(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifySignedToken(token: string, secret: string): SignedTokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  if (!verifyHmacSignature(encoded, secret, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedTokenClaims;
    if (!parsed.exp || Date.now() > parsed.exp * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
