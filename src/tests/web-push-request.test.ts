import { generateKeyPairSync, randomBytes } from "node:crypto";
import { generateRequestDetails, generateVAPIDKeys, setVapidDetails } from "web-push";
import { describe, expect, it } from "vitest";
import { buildPushPayload } from "@/lib/notifications/delivery";

const vapid = generateVAPIDKeys();

function base64url(value: Buffer): string {
  return value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A real P-256 subscription key so web-push performs the real encryption. */
function subscription() {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const raw = publicKey.export({ type: "spki", format: "der" });
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint",
    keys: {
      p256dh: base64url(raw.subarray(raw.length - 65)),
      auth: base64url(randomBytes(16)),
    },
  };
}

describe("VAPID push request", () => {
  it("signs and encrypts a reminder for the browser push service", () => {
    setVapidDetails("mailto:notifications@oblee.app", vapid.publicKey, vapid.privateKey);

    const payload = buildPushPayload({
      id: "n1",
      title: "Tomorrow: Rooftop Party",
      body: "Reminder: Rooftop Party at 7:30 PM",
      kind: "reminder_day_before",
      eventId: "e1",
    });

    const request = generateRequestDetails(
      subscription(),
      JSON.stringify(payload),
      { TTL: 60 * 60, urgency: "high" },
    );

    expect(request.endpoint).toBe("https://fcm.googleapis.com/fcm/send/test-endpoint");
    expect(request.method).toBe("POST");
    expect(String(request.headers?.TTL)).toBe("3600");
    expect(request.headers?.Urgency).toBe("high");
    expect(request.headers?.Authorization).toMatch(/^vapid t=/);
    expect(request.headers?.["Content-Encoding"]).toBe("aes128gcm");
    expect(request.body?.length ?? 0).toBeGreaterThan(0);
    expect(request.body).not.toContain("Rooftop");
  });

  it("rejects a subscription whose keys are not a real P-256 pair", () => {
    setVapidDetails("mailto:notifications@oblee.app", vapid.publicKey, vapid.privateKey);
    expect(() =>
      generateRequestDetails(
        { endpoint: "https://fcm.googleapis.com/fcm/send/bad", keys: { p256dh: "short", auth: "short" } },
        "{}",
      ),
    ).toThrow();
  });
});
