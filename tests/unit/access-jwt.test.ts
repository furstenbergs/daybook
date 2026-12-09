import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { normaliseTeamDomain, verifyAccessJwt } from '../../src/worker/access-jwt';

const TEAM = 'example.cloudflareaccess.com';
const AUD = 'test-aud';

let sign: (
  claims: Record<string, unknown>,
  opts?: { aud?: string; iss?: string; exp?: string },
) => Promise<string>;
let keys: ReturnType<typeof createLocalJWKSet>;
let otherSign: typeof sign;

beforeAll(async () => {
  const make = async (kid: string) => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid, alg: 'RS256' };
    const signer: typeof sign = (claims, opts = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid })
        .setIssuer(opts.iss ?? `https://${TEAM}`)
        .setAudience(opts.aud ?? AUD)
        .setIssuedAt()
        .setExpirationTime(opts.exp ?? '1h')
        .sign(privateKey);
    return { jwk, signer };
  };
  const good = await make('k1');
  const rogue = await make('k2');
  keys = createLocalJWKSet({ keys: [good.jwk] });
  sign = good.signer;
  otherSign = rogue.signer;
});

const verify = (token: string) => verifyAccessJwt(token, { teamDomain: TEAM, aud: AUD, keys });

describe('verifyAccessJwt', () => {
  it('accepts a valid token and lower-cases the email', async () => {
    expect(await verify(await sign({ email: 'Stefan@Example.com' }))).toBe('stefan@example.com');
  });

  it('rejects wrong audience, issuer, expired, unknown key, missing email', async () => {
    expect(await verify(await sign({ email: 'a@b.c' }, { aud: 'other' }))).toBeNull();
    expect(
      await verify(await sign({ email: 'a@b.c' }, { iss: 'https://evil.example' })),
    ).toBeNull();
    expect(await verify(await sign({ email: 'a@b.c' }, { exp: '-1m' }))).toBeNull();
    expect(await verify(await otherSign({ email: 'a@b.c' }))).toBeNull();
    expect(await verify(await sign({ common_name: 'service-token' }))).toBeNull();
    expect(await verify('not-a-jwt')).toBeNull();
  });

  it('normalises team domain input', () => {
    expect(normaliseTeamDomain(' https://example.cloudflareaccess.com/ ')).toBe(TEAM);
  });
});
