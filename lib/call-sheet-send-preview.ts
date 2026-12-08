import { prisma } from "@/lib/prisma";
import {
  CALL_SHEET_RECIPIENT_SOURCE_INCLUDE,
  deriveRecipients,
  formatCallTime,
} from "@/lib/call-sheet-recipients";

export async function getCallSheetSendPreview(callSheetId: string) {
  const callSheet = await prisma.callSheet.findFirst({
    where: { id: callSheetId },
    include: CALL_SHEET_RECIPIENT_SOURCE_INCLUDE,
  });
  if (!callSheet) return null;

  const recipients = deriveRecipients(callSheet).map((recipient) => ({
    name: recipient.name,
    email: recipient.email,
    source: recipient.sourceLabel,
    call: formatCallTime(recipient.personalCall),
  }));
  const skipped =
    callSheet.crewCalls.filter((call) => !call.crewMember?.email).length +
    callSheet.keyContacts.filter((contact) => !contact.email).length +
    callSheet.castCalls.filter((call) => !call.castMember?.email).length;

  return { recipients, skipped };
}
