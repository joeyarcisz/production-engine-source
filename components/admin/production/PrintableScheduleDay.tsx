"use client";

import styles from "./PrintableScheduleDay.module.css";

import type { ScheduleCrewEntry, ScheduleEquipmentEntry } from "@/lib/production-types";
import type { PrintBrand } from "@/components/shared/PrintDocShell";
import {
  formatDateLong,
  formatTime,
  groupCrewByDepartment,
} from "@/lib/printable-helpers";

interface PrintableScheduleDayProps {
  date: string;
  /** Workspace wall-clock zone; the crew's day, not the server's. */
  timeZone: string;
  projectTitle: string;
  locationName: string | null;
  locationAddress: string | null;
  startTime: string;
  wrapTime: string | null;
  notes: string | null;
  crewAssignments: ScheduleCrewEntry[];
  equipmentAssignments: ScheduleEquipmentEntry[];
  /** PE seam: print branding is TenantConfig data (donor stamped GLM). */
  brand?: PrintBrand;
}

const DEFAULT_BRAND: PrintBrand = { companyName: "Production Engine" };

// ── Equipment category grouping ──
function groupEquipmentByCategory(equipment: ScheduleEquipmentEntry[]) {
  const grouped: Record<string, ScheduleEquipmentEntry[]> = {};
  for (const item of equipment) {
    const cat = item.category || "Other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(item);
  }
  return Object.entries(grouped).map(([category, items]) => ({ category, items }));
}

export default function PrintableScheduleDay({
  date,
  timeZone,
  projectTitle,
  locationName,
  locationAddress,
  startTime,
  wrapTime,
  notes,
  crewAssignments,
  equipmentAssignments,
  brand = DEFAULT_BRAND,
}: PrintableScheduleDayProps) {
  const crewGroups = groupCrewByDepartment(crewAssignments);
  const equipmentGroups = groupEquipmentByCategory(equipmentAssignments);

  return (
    <>

      <div className={`glm-printable-schedule ${styles.schedule}`}>
        {/* ── HEADER ── */}
        {/* Accent color is decorative only: it tints this rule, never text or fills. */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: `2px solid ${brand.accentColor ?? "#000"}`, paddingBottom: 6, marginBottom: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={brand.logoUrl}
                alt={`${brand.companyName} logo`}
                style={{ maxHeight: 24, maxWidth: 96, objectFit: "contain" }}
              />
            ) : null}
            <div style={{ fontFamily: "'Rajdhani', sans-serif", fontSize: 16, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "#000" }}>
              {brand.companyName}
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: 10, color: "#444", lineHeight: 1.5 }}>
            {brand.email ? <>{brand.email}<br /></> : null}
            {brand.phone ?? null}
          </div>
        </div>

        {/* ── DOC TITLE ── */}
        <div style={{ fontFamily: "'Rajdhani', sans-serif", fontSize: 28, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.15em", color: "#000", textAlign: "center", margin: "6px 0 8px" }}>
          Shoot Day Schedule
        </div>

        {/* ── META GRID ── */}
        <div className="meta-grid pba">
          <div className="meta-cell">
            <div className="meta-label">Production</div>
            <div className="meta-value">{projectTitle}</div>
          </div>
          <div className="meta-cell">
            <div className="meta-label">Date</div>
            <div className="meta-value">{formatDateLong(date, timeZone)}</div>
          </div>
          <div className="meta-cell">
            <div className="meta-label">Location</div>
            <div className="meta-value">{locationName || "TBD"}</div>
          </div>
        </div>

        {/* ── CALL TIME BAR ── */}
        <div className="call-bar pba">
          <div>
            <div className="call-bar-label">Start Time</div>
            <div className="call-bar-time">{formatTime(startTime)}</div>
          </div>
          {wrapTime && (
            <div>
              <div className="call-bar-detail">Est. Wrap</div>
              <div className="call-bar-detail-val">{formatTime(wrapTime)}</div>
            </div>
          )}
          {locationAddress && (
            <div style={{ marginLeft: "auto" }}>
              <div className="call-bar-detail">Address</div>
              <div className="call-bar-detail-val" style={{ fontSize: 10 }}>{locationAddress}</div>
            </div>
          )}
        </div>

        {/* ── CREW BY DEPARTMENT ── */}
        {crewAssignments.length > 0 && (
          <>
            <div className="section-hd">Crew</div>
            {crewGroups.map((group) => (
              <table key={group.department} className="pba" style={{ marginBottom: 4 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "28%" }}>Name</th>
                    <th scope="col" style={{ width: "22%" }}>Role</th>
                    <th scope="col" style={{ width: "15%" }}>Call Time</th>
                    <th scope="col" style={{ width: "15%" }}>Day Rate</th>
                    <th scope="col" style={{ width: "20%" }}>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="dept-hdr">
                    <td colSpan={5}>{group.department}</td>
                  </tr>
                  {group.members.map((crew) => (
                    <tr key={crew.id}>
                      <td style={{ fontWeight: 500 }}>{crew.name}</td>
                      <td>{crew.role}</td>
                      <td style={{ fontWeight: 600 }}>{crew.callTime ? formatTime(crew.callTime) : "\u00A0"}</td>
                      <td>{crew.rate ? `$${crew.rate}` : "\u00A0"}</td>
                      <td style={{ color: "#666", fontSize: 10 }}>{crew.notes || "\u00A0"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </>
        )}

        {/* ── EQUIPMENT BY CATEGORY ── */}
        {equipmentAssignments.length > 0 && (
          <>
            <div className="section-hd">Equipment</div>
            {equipmentGroups.map((group) => (
              <table key={group.category} className="pba" style={{ marginBottom: 4 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "40%" }}>Item</th>
                    <th scope="col" style={{ width: "15%" }}>Qty</th>
                    <th scope="col" style={{ width: "45%" }}>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="cat-hdr">
                    <td colSpan={3}>{group.category}</td>
                  </tr>
                  {group.items.map((item) => (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 500 }}>{item.itemName}</td>
                      <td>{item.quantity}</td>
                      <td style={{ color: "#666", fontSize: 10 }}>{item.notes || "\u00A0"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </>
        )}

        {/* ── NOTES ── */}
        {notes && (
          <>
            <div className="section-hd">Notes</div>
            <div className="pba" style={{ fontSize: 11, lineHeight: 1.5, whiteSpace: "pre-wrap", marginBottom: 14 }}>
              {notes}
            </div>
          </>
        )}

        {/* ── FOOTER ── */}
        <div className="doc-footer">
          {[brand.companyName, brand.email, brand.phone].filter(Boolean).join(" | ")}
        </div>
      </div>
    </>
  );
}
