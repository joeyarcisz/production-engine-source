import type { DocumentCategory, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS } from "@/lib/quickbooks-payment-methods";
import { PRODUCTION_DOCUMENT_TEMPLATES } from "@/lib/production-document-library";

type Seed = { name: string; slug: string; category: DocumentCategory; description: string; requiresSignature: boolean; isExternal: boolean; fieldSchema: Prisma.InputJsonValue };
const field = (name: string, label: string, type = "text", required = true) => ({ name, label, type, required, prefilledByAdmin: false });
// The producer fills these in the creator and the signer reads them; the sign
// route refuses a signer's value for them (acceptSignerFields). The donor's
// deal memo owns role, dates, rate and terms this way; the crew member's own
// name stays theirs to give.
const producerField = (name: string, label: string, type = "text", required = true) => ({ ...field(name, label, type, required), prefilledByAdmin: true });
const choice = (name: string, label: string, options: readonly { label: string; value: string }[], helpText?: string) => ({ ...field(name, label, "select"), options: options.map((option) => ({ ...option })), ...(helpText ? { helpText } : {}) });
const section = (title: string, fields: Array<ReturnType<typeof field> | ReturnType<typeof choice>>) => ({ sections: [{ title, fields }] });

export const DEFAULT_DOCUMENT_TEMPLATES: Seed[] = [
  { name: "Non-Disclosure Agreement", slug: "nda", category: "LEGAL", description: "Protect confidential project information.", requiresSignature: true, isExternal: true, fieldSchema: section("Agreement", [field("effectiveDate", "Effective date", "date"), field("receivingPartyName", "Receiving party"), field("scope", "Confidential information", "textarea")]) },
  { name: "Independent Contractor Agreement", slug: "independent-contractor-agreement", category: "CREW", description: "Engage an independent production contractor.", requiresSignature: true, isExternal: true, fieldSchema: section("Engagement", [field("contractorName", "Contractor legal name"), field("scopeOfWork", "Scope of work", "textarea"), field("compensation", "Compensation", "currency"), field("startDate", "Start date", "date")]) },
  { name: "Crew Deal Memo", slug: "crew-deal-memo", category: "CREW", description: "Lock crew role, rate, dates, and working terms.", requiresSignature: true, isExternal: true, fieldSchema: section("Deal memo", [field("crewName", "Crew member"), producerField("role", "Role"), producerField("rate", "Rate", "currency"), producerField("workDates", "Work dates", "dateRange"), producerField("terms", "Terms", "textarea", false)]) },
  { name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice and payment details.", requiresSignature: true, isExternal: true, fieldSchema: { sections: [section("Payment summary", [producerField("role", "Role"), producerField("workDates", "Dates worked", "dateRange"), producerField("daysWorked", "Days worked", "number"), producerField("dayRate", "Day rate", "currency"), producerField("kitFee", "Kit fee (per day)", "currency", false), producerField("overtimeHours", "Overtime hours", "number", false), producerField("overtimeAmount", "Overtime amount", "currency", false), producerField("perDiemTotal", "Per diem total", "currency", false), producerField("mileageReimbursement", "Mileage / travel reimbursement", "currency", false), producerField("reimbursements", "Reimbursements", "currency", false), producerField("totalPayment", "Total payment", "currency")]).sections[0], section("Invoice", [field("crewName", "Crew member"), field("invoiceNumber", "Invoice number"), choice("paymentMethod", "How should we pay you?", QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS, "Bank transfer needs your routing and account numbers. Mailed check needs the address to send it to."), field("paymentDetails", "Payment details", "textarea")]).sections[0]] } },
  { name: "Client Invoice", slug: "client-invoice", category: "FINANCIAL", description: "Project invoice issued to the client.", requiresSignature: false, isExternal: true, fieldSchema: section("Invoice", [field("invoiceNumber", "Invoice number"), field("lineItems", "Line items", "lineItems"), field("dueDate", "Due date", "date")]) },
  { name: "Talent Release", slug: "talent-release", category: "LEGAL", description: "Talent release and usage grant.", requiresSignature: true, isExternal: true, fieldSchema: section("Release", [field("talentName", "Talent legal name"), field("productionName", "Production"), field("shootDate", "Shoot date", "date"), field("usageRights", "Usage rights", "textarea")]) },
  { name: "Location Release", slug: "location-release", category: "LEGAL", description: "Permission to film at a location.", requiresSignature: true, isExternal: true, fieldSchema: section("Release", [field("ownerName", "Owner or representative"), field("locationDescription", "Location", "textarea"), field("shootDates", "Shoot dates", "dateRange"), field("conditions", "Conditions", "textarea", false)]) },
];

/**
 * These templates are product-owned, not workspace-owned: there is no route
 * that lets a producer edit one, so `update: {}` was not protecting a
 * customization, it was freezing every existing workspace on whatever schema
 * shipped the day its tenant was created. A workspace that predated the crew
 * invoice's payout question would never have been asked it.
 *
 * fieldSchema and description are refreshed on every read; nothing else is
 * touched, so a name or category a future migration sets stays set.
 */
export async function ensureDefaultDocumentTemplates() {
  const tenantId = requireTenant().tenantId;
  await prisma.$transaction(DEFAULT_DOCUMENT_TEMPLATES.map((template) => prisma.documentTemplate.upsert({
    where: { tenantId_slug: { tenantId, slug: template.slug } },
    update: { fieldSchema: template.fieldSchema, description: template.description },
    create: { tenantId, ...template },
  })));
  // Starter records are private working documents with distinct slugs. Never
  // rewrite a schema used by an existing record or a legacy signing flow.
  await prisma.documentTemplate.createMany({
    data: PRODUCTION_DOCUMENT_TEMPLATES.map((template) => ({
      tenantId,
      slug: template.slug,
      name: template.name,
      category: template.storageCategory,
      description: template.description,
      requiresSignature: false,
      isExternal: false,
      fieldSchema: JSON.parse(JSON.stringify({
        sections: template.sections,
        productionLibrary: { version: template.version, category: template.category },
      })) as Prisma.InputJsonValue,
    })),
    skipDuplicates: true,
  });
}
