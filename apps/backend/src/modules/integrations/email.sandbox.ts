import fs from "fs/promises";
import path from "path";
import { env } from "../../config/env.js";

function resolveMailDir(): string {
  return path.isAbsolute(env.SANDBOX_MAIL_DIR)
    ? env.SANDBOX_MAIL_DIR
    : path.resolve(process.cwd(), env.SANDBOX_MAIL_DIR);
}

export async function writeSandboxEmail(params: {
  to: string;
  subject: string;
  bodyText: string;
  eventType: string;
  calendarIcs?: {
    uid: string;
    summary: string;
    description: string;
    startsAtIso: string;
    endsAtIso: string;
  };
}): Promise<{ filePath: string; icsFilePath?: string }> {
  const dir = resolveMailDir();
  await fs.mkdir(dir, { recursive: true });
  const stamp = Date.now();
  const safeTo = params.to.replace(/[^a-zA-Z0-9._-]/g, "_");
  const filePath = path.join(dir, `${stamp}_${params.eventType}_${safeTo}.json`);
  await fs.writeFile(
    filePath,
    JSON.stringify(
      {
        mode: "SANDBOX",
        sentAt: new Date().toISOString(),
        to: params.to,
        subject: params.subject,
        eventType: params.eventType,
        bodyText: params.bodyText
      },
      null,
      2
    ),
    "utf8"
  );

  let icsFilePath: string | undefined;
  if (params.calendarIcs) {
    const formatIcsDate = (iso: string) =>
      iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const icsContent = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//EduSphere LMS//Calendar Sandbox//EN",
      "BEGIN:VEVENT",
      `UID:${params.calendarIcs.uid}`,
      `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
      `DTSTART:${formatIcsDate(params.calendarIcs.startsAtIso)}`,
      `DTEND:${formatIcsDate(params.calendarIcs.endsAtIso)}`,
      `SUMMARY:${params.calendarIcs.summary}`,
      `DESCRIPTION:${params.calendarIcs.description}`,
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
    icsFilePath = path.join(dir, `${stamp}_${safeTo}.ics`);
    await fs.writeFile(icsFilePath, icsContent, "utf8");
  }

  return { filePath, icsFilePath };
}
