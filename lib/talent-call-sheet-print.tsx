/**
 * Shared print/preview rendering for a TalentCallSheet.
 *
 * Used by:
 *  - app/tcs/[token]/page.tsx   (public talent-facing share view, both the
 *    personalized per-recipient path and the legacy shared-link path)
 *
 * Extracted from the prior inline /tcs/[token]/page.tsx so the personalized
 * recipient view and the anonymous shared-link view render an identical body.
 * Mirrors lib/call-sheet-print's CALL_SHEET_PRINT_INCLUDE + CallSheetPrintBody.
 */
import type { ReactNode } from "react";
import type { Prisma } from "@prisma/client";
import {
  PrintDocShell,
  PrintTitle,
  PrintMetaGrid,
  PrintSection,
  PrintTh,
  PrintTd,
  PrintKVRow,
  PrintDisclaimer,
  formatShootDate,
  emptyIfPlaceholder,
} from "@/components/shared/PrintDocShell";
import { formatTime } from "@/lib/printable-helpers";
import {
  getWorkspaceBrand,
  type WorkspaceBrand,
} from "@/lib/tenant-branding";

export const TALENT_CALL_SHEET_PRINT_INCLUDE = {
  // PE seam: donor Project.title is Project.name here (module 3).
  project: { select: { name: true, clientName: true } },
  talentCalls: { orderBy: { callTime: "asc" } },
} satisfies Prisma.TalentCallSheetInclude;

export type TalentCallSheetPrintData = Prisma.TalentCallSheetGetPayload<{
  include: typeof TALENT_CALL_SHEET_PRINT_INCLUDE;
}>;

type TalentCallForPrint = TalentCallSheetPrintData["talentCalls"][number];

/**
 * Does this talent have detail worth a block under the call table?
 *
 * realTimePostingAllowed is Boolean @default(false), so a false is
 * indistinguishable from a producer who never opened that checkbox. Only an
 * affirmative true counts here and only a true is stated below, because
 * printing "not allowed" by default would put a restriction on the sheet that
 * nobody chose.
 */
function hasTalentDetail(t: TalentCallForPrint): boolean {
  return Boolean(
    t.scenes ||
      t.notes ||
      t.onSetLiaison ||
      t.onSetLiaisonPhone ||
      t.contentCaptureStart ||
      t.contentCaptureEnd ||
      t.contentCaptureLocation ||
      t.contentCaptureCrewSupport ||
      t.contentCaptureNotes ||
      t.draftSubmissionDeadline ||
      t.realTimePostingAllowed,
  );
}

/** A named contact and a tappable number, or whichever of the two is set. */
function ContactRow({
  label,
  name,
  phone,
}: {
  label: string;
  name: string | null;
  phone: string | null;
}) {
  if (!name && !phone) return null;
  return (
    <PrintKVRow
      label={label}
      value={
        <>
          {name}
          {name && phone ? ", " : ""}
          {phone && (
            <a href={`tel:${phone}`} className="text-black">
              {phone}
            </a>
          )}
        </>
      }
    />
  );
}

/** One labelled line inside a talent's block, matching the "Scenes: " shape. */
function DetailLine({ label, value }: { label: string; value: ReactNode }) {
  if (!value) return null;
  return (
    <div className="text-gray-700">
      <span className="text-gray-500">{label}: </span>
      {value}
    </div>
  );
}

export async function TalentCallSheetPrintBody(props: {
  tcs: TalentCallSheetPrintData;
  sentWithFrom?: string | null;
  brand?: WorkspaceBrand;
}) {
  // The re-entry builds a FRESH tenant context, so any timezone the auth seam
  // stamped is gone, and /tcs/[token] has no session to have stamped one.
  // Resolve it and put it back: talent read the date on this page and drive to
  // set on it.
  const { withTenant } = await import("@/lib/tenant-context");
  const { getTenantTimeZone } = await import("@/lib/tenant-timezone");
  const tenantId = props.tcs.tenantId;
  const timeZone = await withTenant({ tenantId }, () => getTenantTimeZone());
  return withTenant({ tenantId, timezone: timeZone }, () =>
    TalentCallSheetPrintBodyInner({ ...props, timeZone }),
  );
}

async function TalentCallSheetPrintBodyInner({
  tcs,
  sentWithFrom,
  brand: suppliedBrand,
  timeZone,
}: {
  tcs: TalentCallSheetPrintData;
  sentWithFrom?: string | null;
  brand?: WorkspaceBrand;
  timeZone: string;
}) {
  const brand = suppliedBrand ?? (await getWorkspaceBrand());
  const generalCall = formatTime(tcs.generalCallTime);
  const wrap = formatTime(tcs.wrapTime);
  const hasWeather =
    !!emptyIfPlaceholder(tcs.weatherSummary) ||
    !!emptyIfPlaceholder(tcs.weatherTemp) ||
    !!emptyIfPlaceholder(tcs.sunrise) ||
    !!emptyIfPlaceholder(tcs.sunset);

  return (
    <PrintDocShell
      brand={brand}
      sentWithFrom={
        brand.showPoweredByOnPublicPages ? sentWithFrom : null
      }
    >
      <PrintTitle title="Talent Call Sheet" />

      <PrintMetaGrid
        cells={[
          // PE seam: donor Project.title is Project.name here (module 3).
          { label: "Production", value: tcs.project.name },
          { label: "Client", value: emptyIfPlaceholder(tcs.project.clientName) },
          { label: "Date", value: formatShootDate(tcs.shootDate, timeZone) },
          { label: "Location", value: emptyIfPlaceholder(tcs.locationName) },
        ]}
      />

      <div className="bg-black text-white px-4 py-3 my-3 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-2">
          <span className="font-heading uppercase tracking-[0.1em] text-[11px] text-gray-400">
            General Call
          </span>
          <span className="font-heading text-2xl font-bold tabular-nums">
            {generalCall ?? "TBD"}
          </span>
        </div>
        <CallStat label="Sunrise" value={emptyIfPlaceholder(tcs.sunrise)} />
        <CallStat label="Sunset" value={emptyIfPlaceholder(tcs.sunset)} />
        <CallStat label="Est. Wrap" value={wrap} />
      </div>

      {(tcs.locationName || tcs.locationAddress) && (
        <PrintSection title="Location">
          <div className="border border-gray-300 p-3 text-xs">
            {tcs.locationName && (
              <div className="font-heading uppercase tracking-[0.08em] text-[12px] font-bold text-black mb-2">
                {tcs.locationName}
              </div>
            )}
            <table className="w-full text-xs">
              <tbody>
                {tcs.locationAddress && (
                  <PrintKVRow
                    label="Address"
                    value={
                      <a
                        href={`https://maps.apple.com/?q=${encodeURIComponent(tcs.locationAddress)}`}
                        className="text-black underline"
                      >
                        {tcs.locationAddress}
                      </a>
                    }
                  />
                )}
                {tcs.talentEntrance && (
                  <PrintKVRow label="Entrance" value={tcs.talentEntrance} />
                )}
                {tcs.holdingLocation && (
                  <PrintKVRow label="Holding" value={tcs.holdingLocation} />
                )}
                {tcs.parkingNotes && (
                  <PrintKVRow
                    label="Parking"
                    value={
                      <span className="whitespace-pre-wrap">
                        {tcs.parkingNotes}
                      </span>
                    }
                  />
                )}
              </tbody>
            </table>
          </div>
        </PrintSection>
      )}

      {tcs.talentCalls.length > 0 && (
        <PrintSection title="Talent">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-32">Talent</PrintTh>
                <PrintTh>Character</PrintTh>
                <PrintTh className="w-20">Call</PrintTh>
                <PrintTh className="w-20">HMU</PrintTh>
                <PrintTh className="w-20">Wardrobe</PrintTh>
                <PrintTh className="w-20">On Set</PrintTh>
              </tr>
            </thead>
            <tbody>
              {tcs.talentCalls.map((t) => (
                <tr key={t.id} className="border-t border-gray-200">
                  <PrintTd>
                    <div className="font-semibold">{t.name}</div>
                    {t.roleType && (
                      <div className="text-[10px] text-gray-600 uppercase tracking-[0.08em] mt-0.5">
                        {t.roleType.replace(/_/g, " ")}
                      </div>
                    )}
                  </PrintTd>
                  <PrintTd className="text-gray-700">
                    {t.characterName ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(t.callTime) ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(t.hmuTime) ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(t.wardrobeTime) ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(t.onSetTime) ?? ""}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>

          {tcs.talentCalls.some(hasTalentDetail) && (
            <div className="mt-3 space-y-2 text-xs">
              {tcs.talentCalls.filter(hasTalentDetail).map((t) => (
                <div
                  key={`notes-${t.id}`}
                  className="border-l-2 border-gray-300 pl-3"
                >
                  <div className="font-semibold text-black">{t.name}</div>
                  <DetailLine label="Scenes" value={t.scenes} />
                  {/* The disclaimer at the foot of this sheet tells talent to
                      contact the on-set liaison. The producer fills that name
                      and number in on the talent's own row, and until this
                      line existed the document named the person to call and
                      then refused to say who they were. */}
                  {(t.onSetLiaison || t.onSetLiaisonPhone) && (
                    <div className="text-gray-700">
                      <span className="text-gray-500">On-set liaison: </span>
                      {t.onSetLiaison}
                      {t.onSetLiaison && t.onSetLiaisonPhone ? ", " : ""}
                      {t.onSetLiaisonPhone && (
                        <a
                          href={`tel:${t.onSetLiaisonPhone}`}
                          className="text-black"
                        >
                          {t.onSetLiaisonPhone}
                        </a>
                      )}
                    </div>
                  )}
                  {(t.contentCaptureStart || t.contentCaptureEnd) && (
                    <DetailLine
                      label="Content capture"
                      value={[
                        formatTime(t.contentCaptureStart),
                        formatTime(t.contentCaptureEnd),
                      ]
                        .filter(Boolean)
                        .join(" to ")}
                    />
                  )}
                  <DetailLine
                    label="Capture location"
                    value={t.contentCaptureLocation}
                  />
                  <DetailLine
                    label="Crew support"
                    value={t.contentCaptureCrewSupport}
                  />
                  <DetailLine
                    label="Capture notes"
                    value={t.contentCaptureNotes}
                  />
                  <DetailLine
                    label="Draft deadline"
                    value={t.draftSubmissionDeadline}
                  />
                  {t.realTimePostingAllowed && (
                    <DetailLine label="Real-time posting" value="Allowed" />
                  )}
                  {t.notes && (
                    <div className="text-gray-700 whitespace-pre-wrap mt-0.5">
                      {t.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </PrintSection>
      )}

      {(tcs.wardrobeNotes ||
        tcs.mealInfo ||
        tcs.wifiNetwork ||
        tcs.wifiPassword ||
        tcs.fileTransferMethod ||
        tcs.fileTransferLink) && (
        <PrintSection title="Production Info">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              {tcs.wardrobeNotes && (
                <PrintKVRow
                  label="Wardrobe"
                  value={
                    <span className="whitespace-pre-wrap">
                      {tcs.wardrobeNotes}
                    </span>
                  }
                />
              )}
              {tcs.mealInfo && (
                <PrintKVRow
                  label="Meals"
                  value={
                    <span className="whitespace-pre-wrap">{tcs.mealInfo}</span>
                  }
                />
              )}
              {tcs.wifiNetwork && (
                <PrintKVRow label="Wi-Fi" value={tcs.wifiNetwork} />
              )}
              {tcs.wifiPassword && (
                <PrintKVRow label="Wi-Fi Password" value={tcs.wifiPassword} />
              )}
              {tcs.fileTransferMethod && (
                <PrintKVRow
                  label="File Transfer"
                  value={tcs.fileTransferMethod}
                />
              )}
              {tcs.fileTransferLink && (
                <PrintKVRow
                  label="Transfer Link"
                  value={
                    <a href={tcs.fileTransferLink} className="text-black underline">
                      {tcs.fileTransferLink}
                    </a>
                  }
                />
              )}
            </tbody>
          </table>
        </PrintSection>
      )}

      {hasWeather && (
        <PrintSection title="Weather Forecast">
          <div className="border border-gray-300 p-3">
            {emptyIfPlaceholder(tcs.weatherSummary) && (
              <p className="text-xs text-black leading-relaxed mb-2 whitespace-pre-wrap">
                {tcs.weatherSummary}
              </p>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {emptyIfPlaceholder(tcs.weatherTemp) && (
                <KV label="Temp" value={tcs.weatherTemp!} />
              )}
              {emptyIfPlaceholder(tcs.sunrise) && (
                <KV label="Sunrise" value={tcs.sunrise!} />
              )}
              {emptyIfPlaceholder(tcs.sunset) && (
                <KV label="Sunset" value={tcs.sunset!} />
              )}
            </div>
          </div>
        </PrintSection>
      )}

      {tcs.hospitalName && (
        <PrintSection title="Nearest Hospital">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              <PrintKVRow label="Hospital" value={tcs.hospitalName} />
              {tcs.hospitalAddress && (
                <PrintKVRow
                  label="Address"
                  value={
                    <a
                      href={`https://maps.apple.com/?q=${encodeURIComponent(tcs.hospitalAddress)}`}
                      className="text-black underline"
                    >
                      {tcs.hospitalAddress}
                    </a>
                  }
                />
              )}
              {tcs.hospitalPhone && (
                <PrintKVRow
                  label="Phone"
                  value={
                    <a href={`tel:${tcs.hospitalPhone}`} className="text-black">
                      {tcs.hospitalPhone}
                    </a>
                  }
                />
              )}
              {tcs.hospitalDistance && (
                <PrintKVRow label="Distance" value={tcs.hospitalDistance} />
              )}
            </tbody>
          </table>
        </PrintSection>
      )}

      {/*
        * Everything below is typed on the talent call sheet and shown back in
        * the producer's own view of it, so the producer has every reason to
        * believe talent received it. None of it printed. A talent sheet whose
        * whole subject is branded content was reaching the person making that
        * content without the brand contact, the compliance contact, the
        * embargo, or the approved hashtags.
        */}
      {(tcs.brandRepName ||
        tcs.brandRepPhone ||
        tcs.socialCoordinatorName ||
        tcs.socialCoordinatorPhone ||
        tcs.complianceContactName ||
        tcs.complianceContactPhone ||
        tcs.productStagingLead) && (
        <PrintSection title="Brand Contacts">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              <ContactRow
                label="Brand Rep"
                name={tcs.brandRepName}
                phone={tcs.brandRepPhone}
              />
              <ContactRow
                label="Social"
                name={tcs.socialCoordinatorName}
                phone={tcs.socialCoordinatorPhone}
              />
              <ContactRow
                label="Compliance"
                name={tcs.complianceContactName}
                phone={tcs.complianceContactPhone}
              />
              {tcs.productStagingLead && (
                <PrintKVRow
                  label="Product Staging"
                  value={tcs.productStagingLead}
                />
              )}
            </tbody>
          </table>
        </PrintSection>
      )}

      {(tcs.embargoNotes || tcs.approvedHashtags || tcs.postingProtocol) && (
        <PrintSection title="Publishing">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              {tcs.embargoNotes && (
                <PrintKVRow
                  label="Embargo"
                  value={
                    <span className="whitespace-pre-wrap">
                      {tcs.embargoNotes}
                    </span>
                  }
                />
              )}
              {tcs.approvedHashtags && (
                <PrintKVRow
                  label="Hashtags"
                  value={
                    <span className="whitespace-pre-wrap">
                      {tcs.approvedHashtags}
                    </span>
                  }
                />
              )}
              {tcs.postingProtocol && (
                <PrintKVRow
                  label="Protocol"
                  value={
                    <span className="whitespace-pre-wrap">
                      {tcs.postingProtocol}
                    </span>
                  }
                />
              )}
            </tbody>
          </table>
        </PrintSection>
      )}

      {tcs.specialInstructions && (
        <PrintSection title="Special Instructions">
          <div className="text-xs text-black leading-relaxed whitespace-pre-wrap border border-gray-300 p-3">
            {tcs.specialInstructions}
          </div>
        </PrintSection>
      )}

      {tcs.generalNotes && (
        <PrintSection title="Notes">
          <div className="text-xs text-black leading-relaxed whitespace-pre-wrap border border-gray-300 p-3">
            {tcs.generalNotes}
          </div>
        </PrintSection>
      )}

      <PrintDisclaimer>
        <strong>Call times above are TALENT CALL.</strong> Please arrive
        ready for HMU and wardrobe at the times listed. If you are going to
        be late or have any questions, contact your producer or the on-set
        liaison immediately.
      </PrintDisclaimer>
    </PrintDocShell>
  );
}

function CallStat({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  if (!value) return null;
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="font-heading uppercase tracking-[0.06em] text-[10px] text-gray-400 font-semibold">
        {label}
      </span>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-heading uppercase tracking-[0.06em] text-[9px] text-gray-600 font-semibold">
        {label}
      </div>
      <div className="text-[11px] text-black">{value}</div>
    </div>
  );
}
