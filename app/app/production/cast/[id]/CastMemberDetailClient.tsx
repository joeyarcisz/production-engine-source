"use client";

import { useState, useEffect, type FormEvent } from "react";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { useParams } from "next/navigation";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import TierBadge from "@/components/admin/production/TierBadge";
import BookingStatusBadge from "@/components/admin/production/BookingStatusBadge";
import {
  roleTypeLabel,
  UNION_STATUS_CONFIG,
  SOCIAL_PLATFORM_CONFIG,
} from "@/lib/cast-types";
import TalentIntelligencePanel from "./TalentIntelligencePanel";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ProjectCastItem {
  id: string;
  bookingStatus: string;
  characterName: string | null;
  roleType: string | null;
  projectId: string;
  releaseFormStatus?: string;
  w9Status?: string;
  totalFee?: number | null;
  dayRate?: number | null;
  usageTerritory?: string | null;
  usageDuration?: string | null;
  broadcastAllowed?: boolean;
  paidSocialAllowed?: boolean;
  travelRequired?: boolean;
  project: { title: string; status: string; deletedAt: string | null };
  _count: { deliverables: number };
}

interface CastMember {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  agentName: string | null;
  agentEmail: string | null;
  agentPhone: string | null;
  managerName: string | null;
  managerEmail: string | null;
  managerPhone: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  city: string | null;
  state: string | null;
  photoUrl: string | null;
  height: string | null;
  weight: string | null;
  shirtSize: string | null;
  pantSize: string | null;
  shoeSize: string | null;
  dressSize: string | null;
  unionStatus: string;
  website: string | null;
  imdbUrl: string | null;
  dietaryRestrictions: string | null;
  allergies: string | null;
  previousBrandWork: string | null;
  tags: string | null;
  rating: number | null;
  notes: string | null;
  influencerTier: string;
  instagramHandle: string | null;
  tiktokHandle: string | null;
  youtubeHandle: string | null;
  xHandle: string | null;
  primaryPlatform: string | null;
  followerCount: number | null;
  engagementRate: number | null;
  contentNiche: string | null;
  audienceDemoSummary: string | null;
  contentStyle: string | null;
  preferredFormats: string | null;
  mediaKitUrl: string | null;
  hasOwnCrew: boolean;
  deletedAt: string | null;
  projectCasts: ProjectCastItem[];
  contact: { id: string; name: string } | null;
}

interface FormState {
  name: string;
  email: string;
  phone: string;
  agentName: string;
  agentEmail: string;
  agentPhone: string;
  managerName: string;
  managerEmail: string;
  managerPhone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  city: string;
  state: string;
  isInfluencer: boolean;
  unionStatus: string;
  website: string;
  imdbUrl: string;
  dietaryRestrictions: string;
  allergies: string;
  tags: string;
  rating: string;
  notes: string;
  photoUrl: string;
  height: string;
  weight: string;
  shirtSize: string;
  pantSize: string;
  shoeSize: string;
  dressSize: string;
  instagramHandle: string;
  tiktokHandle: string;
  youtubeHandle: string;
  xHandle: string;
  primaryPlatform: string;
  followerCount: string;
  engagementRate: string;
  contentNiche: string;
  audienceDemoSummary: string;
  contentStyle: string;
  preferredFormats: string;
  mediaKitUrl: string;
  hasOwnCrew: boolean;
  previousBrandWork: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatFollowers(count: number | null): string {
  if (!count) return "";
  if (count >= 1_000_000)
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(0)}K`;
  return String(count);
}

function nameHash(name: string): string {
  const colors = [
    "#4CAF50",
    "#2196F3",
    "#F5A623",
    "#9C27B0",
    "#FF5722",
    "#00BCD4",
    "#607D8B",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) & 0xffff;
  }
  return colors[hash % colors.length];
}

function getPrimaryHandle(member: CastMember): string | null {
  if (member.instagramHandle) return `@${member.instagramHandle}`;
  if (member.tiktokHandle) return `@${member.tiktokHandle}`;
  if (member.youtubeHandle) return `@${member.youtubeHandle}`;
  if (member.xHandle) return `@${member.xHandle}`;
  return null;
}

function hasSocialData(member: CastMember): boolean {
  return !!(
    member.instagramHandle ||
    member.tiktokHandle ||
    member.youtubeHandle ||
    member.xHandle ||
    member.followerCount ||
    member.primaryPlatform
  );
}

function formFromMember(m: CastMember): FormState {
  return {
    name: m.name ?? "",
    email: m.email ?? "",
    phone: m.phone ?? "",
    agentName: m.agentName ?? "",
    agentEmail: m.agentEmail ?? "",
    agentPhone: m.agentPhone ?? "",
    managerName: m.managerName ?? "",
    managerEmail: m.managerEmail ?? "",
    managerPhone: m.managerPhone ?? "",
    emergencyContactName: m.emergencyContactName ?? "",
    emergencyContactPhone: m.emergencyContactPhone ?? "",
    city: m.city ?? "",
    state: m.state ?? "",
    isInfluencer: hasSocialData(m),
    unionStatus: m.unionStatus ?? "NON_UNION",
    website: m.website ?? "",
    imdbUrl: m.imdbUrl ?? "",
    dietaryRestrictions: m.dietaryRestrictions ?? "",
    allergies: m.allergies ?? "",
    tags: m.tags ?? "",
    rating: m.rating != null ? String(m.rating) : "",
    notes: m.notes ?? "",
    photoUrl: m.photoUrl ?? "",
    height: m.height ?? "",
    weight: m.weight ?? "",
    shirtSize: m.shirtSize ?? "",
    pantSize: m.pantSize ?? "",
    shoeSize: m.shoeSize ?? "",
    dressSize: m.dressSize ?? "",
    instagramHandle: m.instagramHandle ?? "",
    tiktokHandle: m.tiktokHandle ?? "",
    youtubeHandle: m.youtubeHandle ?? "",
    xHandle: m.xHandle ?? "",
    primaryPlatform: m.primaryPlatform ?? "",
    followerCount: m.followerCount != null ? String(m.followerCount) : "",
    engagementRate: m.engagementRate != null ? String(m.engagementRate) : "",
    contentNiche: m.contentNiche ?? "",
    audienceDemoSummary: m.audienceDemoSummary ?? "",
    contentStyle: m.contentStyle ?? "",
    preferredFormats: m.preferredFormats ?? "",
    mediaKitUrl: m.mediaKitUrl ?? "",
    hasOwnCrew: m.hasOwnCrew ?? false,
    previousBrandWork: m.previousBrandWork ?? "",
  };
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const labelClasses =
  "block text-[10px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]";

const valueClasses = "text-white text-sm";

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  if (!value) return null;
  return (
    <div>
      <p className={labelClasses}>{label}</p>
      <p className={valueClasses}>{value}</p>
    </div>
  );
}

function StarRating({ rating }: { rating: number | null }) {
  if (!rating) return null;
  const stars = Math.round(Math.min(5, Math.max(0, rating)));
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: 5 }).map((_, i) => (
        <span key={i} className={i < stars ? "text-[#F5A623]" : "text-muted"}>
          ★
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit Modal
// ---------------------------------------------------------------------------

function EditModal({
  member,
  onClose,
  onSaved,
}: {
  member: CastMember;
  onClose: () => void;
  onSaved: (updated: CastMember) => void;
}) {
  const [form, setForm] = useState<FormState>(formFromMember(member));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isInfluencerRole = form.isInfluencer || hasSocialData(member);

  function set(field: keyof FormState) {
    return (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      const value =
        e.target.type === "checkbox"
          ? (e.target as HTMLInputElement).checked
          : e.target.value;
      setForm((prev) => ({ ...prev, [field]: value }));
    };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);

    const data = {
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      agentName: form.agentName.trim() || null,
      agentEmail: form.agentEmail.trim() || null,
      agentPhone: form.agentPhone.trim() || null,
      managerName: form.managerName.trim() || null,
      managerEmail: form.managerEmail.trim() || null,
      managerPhone: form.managerPhone.trim() || null,
      emergencyContactName: form.emergencyContactName.trim() || null,
      emergencyContactPhone: form.emergencyContactPhone.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      unionStatus: form.unionStatus || "NON_UNION",
      website: form.website.trim() || null,
      imdbUrl: form.imdbUrl.trim() || null,
      dietaryRestrictions: form.dietaryRestrictions.trim() || null,
      allergies: form.allergies.trim() || null,
      tags: form.tags.trim() || null,
      rating: form.rating ? Number(form.rating) : null,
      notes: form.notes.trim() || null,
      photoUrl: form.photoUrl.trim() || null,
      height: form.height.trim() || null,
      weight: form.weight.trim() || null,
      shirtSize: form.shirtSize.trim() || null,
      pantSize: form.pantSize.trim() || null,
      shoeSize: form.shoeSize.trim() || null,
      dressSize: form.dressSize.trim() || null,
      instagramHandle: form.instagramHandle.trim() || null,
      tiktokHandle: form.tiktokHandle.trim() || null,
      youtubeHandle: form.youtubeHandle.trim() || null,
      xHandle: form.xHandle.trim() || null,
      primaryPlatform: form.primaryPlatform || null,
      followerCount: form.followerCount ? Number(form.followerCount) : null,
      engagementRate: form.engagementRate ? Number(form.engagementRate) : null,
      contentNiche: form.contentNiche.trim() || null,
      audienceDemoSummary: form.audienceDemoSummary.trim() || null,
      contentStyle: form.contentStyle.trim() || null,
      preferredFormats: form.preferredFormats.trim() || null,
      mediaKitUrl: form.mediaKitUrl.trim() || null,
      hasOwnCrew: form.hasOwnCrew,
      previousBrandWork: form.previousBrandWork.trim() || null,
    };

    try {
      const res = await fetch(`/api/production/cast/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The cast member could not be saved. Try again.",
          ),
        );
      }

      const updated = await res.json();
      onSaved({ ...member, ...updated });
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The cast member could not be saved. Try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  return (
    <DialogShell
      open
      onClose={onClose}
      title="Edit Cast Member"
      closeLabel="Close edit cast member dialog"
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Contact Info */}
        <details className="open:space-y-5" open>
          <summary className="form-band">Contact Info</summary>
          <div>
            <ProjectPersonSearchField
              id="edit-name"
              label="Name *"
              value={form.name}
              onChange={(v) => setForm((f) => ({ ...f, name: v }))}
              onSelect={(person) =>
                setForm((f) => ({ ...f, name: person.displayName }))
              }
              inputClassName={inputClasses}
              labelClassName={labelClasses}
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-email" className={labelClasses}>
                Email
              </label>
              <input
                id="edit-email"
                type="email"
                value={form.email}
                onChange={set("email")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-phone" className={labelClasses}>
                Phone
              </label>
              <input
                id="edit-phone"
                type="tel"
                value={form.phone}
                onChange={set("phone")}
                className={inputClasses}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <ProjectPersonSearchField
                id="edit-agentName"
                label="Agent Name"
                value={form.agentName}
                onChange={(v) => setForm((f) => ({ ...f, agentName: v }))}
                onSelect={(person) =>
                  setForm((f) => ({ ...f, agentName: person.displayName }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-agentEmail" className={labelClasses}>
                Agent Email
              </label>
              <input
                id="edit-agentEmail"
                type="email"
                value={form.agentEmail}
                onChange={set("agentEmail")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-agentPhone" className={labelClasses}>
                Agent Phone
              </label>
              <input
                id="edit-agentPhone"
                type="tel"
                value={form.agentPhone}
                onChange={set("agentPhone")}
                className={inputClasses}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <ProjectPersonSearchField
                id="edit-managerName"
                label="Manager Name"
                value={form.managerName}
                onChange={(v) => setForm((f) => ({ ...f, managerName: v }))}
                onSelect={(person) =>
                  setForm((f) => ({ ...f, managerName: person.displayName }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-managerEmail" className={labelClasses}>
                Manager Email
              </label>
              <input
                id="edit-managerEmail"
                type="email"
                value={form.managerEmail}
                onChange={set("managerEmail")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-managerPhone" className={labelClasses}>
                Manager Phone
              </label>
              <input
                id="edit-managerPhone"
                type="tel"
                value={form.managerPhone}
                onChange={set("managerPhone")}
                className={inputClasses}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <ProjectPersonSearchField
                id="edit-emergencyContactName"
                label="Emergency Contact"
                value={form.emergencyContactName}
                onChange={(v) =>
                  setForm((f) => ({ ...f, emergencyContactName: v }))
                }
                onSelect={(person) =>
                  setForm((f) => ({
                    ...f,
                    emergencyContactName: person.displayName,
                  }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <label
                htmlFor="edit-emergencyContactPhone"
                className={labelClasses}
              >
                Emergency Phone
              </label>
              <input
                id="edit-emergencyContactPhone"
                type="tel"
                value={form.emergencyContactPhone}
                onChange={set("emergencyContactPhone")}
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        {/* Location */}
        <details className="open:space-y-5">
          <summary className="form-band">Location</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-city" className={labelClasses}>
                City
              </label>
              <input
                id="edit-city"
                type="text"
                value={form.city}
                onChange={set("city")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-state" className={labelClasses}>
                State
              </label>
              <input
                id="edit-state"
                type="text"
                value={form.state}
                onChange={set("state")}
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        {/* Professional */}
        <details className="open:space-y-5">
          <summary className="form-band">Professional</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-unionStatus" className={labelClasses}>
                Union Status
              </label>
              <select
                id="edit-unionStatus"
                value={form.unionStatus}
                onChange={set("unionStatus")}
                className={selectClasses}
              >
                {UNION_STATUS_CONFIG.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isInfluencer}
                  onChange={set("isInfluencer")}
                  className="accent-steel w-4 h-4"
                />
                <span className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Influencer / Creator
                  <span className="block normal-case tracking-normal text-muted/60 text-[10px] mt-0.5 font-normal">
                    Shows social media &amp; creator fields
                  </span>
                </span>
              </label>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-website" className={labelClasses}>
                Website
              </label>
              <input
                id="edit-website"
                type="url"
                value={form.website}
                onChange={set("website")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-imdbUrl" className={labelClasses}>
                IMDB URL
              </label>
              <input
                id="edit-imdbUrl"
                type="url"
                value={form.imdbUrl}
                onChange={set("imdbUrl")}
                className={inputClasses}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-dietaryRestrictions"
                className={labelClasses}
              >
                Dietary Restrictions
              </label>
              <input
                id="edit-dietaryRestrictions"
                type="text"
                value={form.dietaryRestrictions}
                onChange={set("dietaryRestrictions")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-allergies" className={labelClasses}>
                Allergies
              </label>
              <input
                id="edit-allergies"
                type="text"
                value={form.allergies}
                onChange={set("allergies")}
                className={inputClasses}
              />
            </div>
          </div>
          <div>
            <label htmlFor="edit-previousBrandWork" className={labelClasses}>
              Previous Brand Work
            </label>
            <textarea
              id="edit-previousBrandWork"
              value={form.previousBrandWork}
              onChange={set("previousBrandWork")}
              rows={3}
              className={inputClasses}
            />
          </div>
          <div>
            <label htmlFor="edit-tags" className={labelClasses}>
              Tags
            </label>
            <input
              id="edit-tags"
              type="text"
              value={form.tags}
              onChange={set("tags")}
              className={inputClasses}
              placeholder="comma-separated"
            />
          </div>
          <div>
            <label htmlFor="edit-rating" className={labelClasses}>
              Rating (1–5)
            </label>
            <input
              id="edit-rating"
              type="number"
              min="1"
              max="5"
              step="1"
              value={form.rating}
              onChange={set("rating")}
              className={inputClasses}
            />
          </div>
          <div>
            <label htmlFor="edit-notes" className={labelClasses}>
              Notes
            </label>
            <textarea
              id="edit-notes"
              value={form.notes}
              onChange={set("notes")}
              rows={3}
              className={inputClasses}
            />
          </div>
        </details>

        {/* Physical / Wardrobe */}
        <details className="open:space-y-5">
          <summary className="form-band">Physical / Wardrobe</summary>
          <div>
            <label htmlFor="edit-photoUrl" className={labelClasses}>
              Photo URL
            </label>
            <input
              id="edit-photoUrl"
              type="url"
              value={form.photoUrl}
              onChange={set("photoUrl")}
              className={inputClasses}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="edit-height" className={labelClasses}>
                Height
              </label>
              <input
                id="edit-height"
                type="text"
                value={form.height}
                onChange={set("height")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-weight" className={labelClasses}>
                Weight
              </label>
              <input
                id="edit-weight"
                type="text"
                value={form.weight}
                onChange={set("weight")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-shirtSize" className={labelClasses}>
                Shirt Size
              </label>
              <input
                id="edit-shirtSize"
                type="text"
                value={form.shirtSize}
                onChange={set("shirtSize")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-pantSize" className={labelClasses}>
                Pant Size
              </label>
              <input
                id="edit-pantSize"
                type="text"
                value={form.pantSize}
                onChange={set("pantSize")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-shoeSize" className={labelClasses}>
                Shoe Size
              </label>
              <input
                id="edit-shoeSize"
                type="text"
                value={form.shoeSize}
                onChange={set("shoeSize")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-dressSize" className={labelClasses}>
                Dress Size
              </label>
              <input
                id="edit-dressSize"
                type="text"
                value={form.dressSize}
                onChange={set("dressSize")}
                className={inputClasses}
              />
            </div>
          </div>
        </details>

        {/* Social Media */}
        {isInfluencerRole && (
          <details className="open:space-y-5">
            <summary className="form-band">Social Media</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="edit-instagramHandle" className={labelClasses}>
                  Instagram
                </label>
                <input
                  id="edit-instagramHandle"
                  type="text"
                  value={form.instagramHandle}
                  onChange={set("instagramHandle")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="edit-tiktokHandle" className={labelClasses}>
                  TikTok
                </label>
                <input
                  id="edit-tiktokHandle"
                  type="text"
                  value={form.tiktokHandle}
                  onChange={set("tiktokHandle")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="edit-youtubeHandle" className={labelClasses}>
                  YouTube
                </label>
                <input
                  id="edit-youtubeHandle"
                  type="text"
                  value={form.youtubeHandle}
                  onChange={set("youtubeHandle")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="edit-xHandle" className={labelClasses}>
                  X (Twitter)
                </label>
                <input
                  id="edit-xHandle"
                  type="text"
                  value={form.xHandle}
                  onChange={set("xHandle")}
                  className={inputClasses}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="edit-primaryPlatform" className={labelClasses}>
                  Primary Platform
                </label>
                <select
                  id="edit-primaryPlatform"
                  value={form.primaryPlatform}
                  onChange={set("primaryPlatform")}
                  className={selectClasses}
                >
                  <option value="">Select...</option>
                  {SOCIAL_PLATFORM_CONFIG.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-followerCount" className={labelClasses}>
                  Follower Count
                </label>
                <input
                  id="edit-followerCount"
                  type="number"
                  min="0"
                  value={form.followerCount}
                  onChange={set("followerCount")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="edit-engagementRate" className={labelClasses}>
                  Engagement Rate (%)
                </label>
                <input
                  id="edit-engagementRate"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.engagementRate}
                  onChange={set("engagementRate")}
                  className={inputClasses}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="edit-contentNiche" className={labelClasses}>
                  Content Niche
                </label>
                <input
                  id="edit-contentNiche"
                  type="text"
                  value={form.contentNiche}
                  onChange={set("contentNiche")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="edit-contentStyle" className={labelClasses}>
                  Content Style
                </label>
                <input
                  id="edit-contentStyle"
                  type="text"
                  value={form.contentStyle}
                  onChange={set("contentStyle")}
                  className={inputClasses}
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="edit-audienceDemoSummary"
                className={labelClasses}
              >
                Audience Demo Summary
              </label>
              <input
                id="edit-audienceDemoSummary"
                type="text"
                value={form.audienceDemoSummary}
                onChange={set("audienceDemoSummary")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-preferredFormats" className={labelClasses}>
                Preferred Formats
              </label>
              <input
                id="edit-preferredFormats"
                type="text"
                value={form.preferredFormats}
                onChange={set("preferredFormats")}
                className={inputClasses}
              />
            </div>
            <div>
              <label htmlFor="edit-mediaKitUrl" className={labelClasses}>
                Media Kit URL
              </label>
              <input
                id="edit-mediaKitUrl"
                type="url"
                value={form.mediaKitUrl}
                onChange={set("mediaKitUrl")}
                className={inputClasses}
              />
            </div>
            <label className="flex items-center gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.hasOwnCrew}
                onChange={set("hasOwnCrew")}
                className="accent-steel w-4 h-4"
              />
              <span className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Has own crew / videographer
              </span>
            </label>
          </details>
        )}

        {error && (
          <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {error}
          </p>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
          >
            Cancel
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function CastMemberDetailClient() {
  const params = useParams();
  const rawId = params?.id;
  const id =
    typeof rawId === "string" ? rawId : Array.isArray(rawId) ? rawId[0] : "";

  const [member, setMember] = useState<CastMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);

  useEffect(() => {
    if (!id) return;
    fetch(`/api/production/cast/${id}`, { credentials: "include" })
      .then(async (res) => {
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        setMember(data);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <AdminPaperPage width="standard">
        <div className="p-8 text-center">
          <p className="text-muted text-sm">Loading...</p>
        </div>
      </AdminPaperPage>
    );
  }

  if (notFound || !member) {
    return (
      <AdminPaperPage width="standard">
        <div className="p-8 text-center space-y-4">
          <p className="text-muted text-sm">Cast member not found.</p>
          <Link
            href="/app/production/cast"
            className="text-steel hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
          >
            Back to Roster
          </Link>
        </div>
      </AdminPaperPage>
    );
  }

  const avatarColor = nameHash(member.name);
  const initial = member.name.charAt(0).toUpperCase();
  const handle = getPrimaryHandle(member);
  const showSocial = hasSocialData(member);
  const unionLabel =
    UNION_STATUS_CONFIG.find((u) => u.value === member.unionStatus)?.label ??
    member.unionStatus;
  const followersFormatted = formatFollowers(member.followerCount);
  const platformLabel =
    SOCIAL_PLATFORM_CONFIG.find((p) => p.value === member.primaryPlatform)
      ?.label ?? null;

  return (
    <AdminPaperPage width="standard">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
        <Link
          href="/app/production/cast"
          className="text-muted hover:text-white transition-colors"
        >
          Cast &amp; Talent
        </Link>
        <span className="text-muted">/</span>
        <span className="text-white">{member.name}</span>
      </div>

      {/* Header card */}
      <div className="dashboard-card">
        <div className="dashboard-card-body">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            {/* Avatar */}
            <div className="flex-shrink-0">
              {member.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={member.photoUrl}
                  alt={member.name}
                  className="w-20 h-20 rounded-full object-cover"
                />
              ) : (
                <div
                  className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-white font-[family-name:var(--font-heading)]"
                  style={{ backgroundColor: avatarColor }}
                >
                  {initial}
                </div>
              )}
            </div>

            {/* Name + meta */}
            <div className="flex-1 min-w-0 space-y-1.5">
              <h1 className="text-xl font-bold text-white font-[family-name:var(--font-heading)] leading-tight">
                {member.name}
              </h1>
              <div className="flex items-center gap-2 flex-wrap">
                <TierBadge tier={member.influencerTier} />
                <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] border border-card-border px-2 py-0.5 rounded-full">
                  {unionLabel}
                </span>
                {member.deletedAt && (
                  <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-2 py-0.5 rounded-full bg-red-900/30 text-red-400">
                    Archived
                  </span>
                )}
              </div>
              {handle && <p className="text-chrome text-sm">{handle}</p>}
              {(followersFormatted || member.engagementRate) && (
                <p className="text-muted text-xs font-[family-name:var(--font-heading)]">
                  {followersFormatted && `${followersFormatted} followers`}
                  {followersFormatted && member.engagementRate && " · "}
                  {member.engagementRate &&
                    `${member.engagementRate}% engagement`}
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-3 sm:flex-shrink-0">
              <button
                onClick={() => setShowEditModal(true)}
                className="bg-steel text-black px-4 py-2 text-[10px] uppercase tracking-widest font-semibold hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
              >
                Edit
              </button>
              <Link
                href="/app/production/cast"
                className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
              >
                Back to Roster
              </Link>
            </div>
          </div>
        </div>
      </div>

      <TalentIntelligencePanel member={member} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Contact Info */}
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Contact Info
            </h2>
          </div>
          <div className="dashboard-card-body space-y-4">
            <InfoRow label="Name" value={member.name} />
            <InfoRow label="Email" value={member.email} />
            <InfoRow label="Phone" value={member.phone} />
            {(member.agentName || member.agentEmail || member.agentPhone) && (
              <div className="pt-2 border-t border-card-border space-y-3">
                <p className={labelClasses}>Agent</p>
                <InfoRow label="Agent Name" value={member.agentName} />
                <InfoRow label="Agent Email" value={member.agentEmail} />
                <InfoRow label="Agent Phone" value={member.agentPhone} />
              </div>
            )}
            {(member.managerName ||
              member.managerEmail ||
              member.managerPhone) && (
              <div className="pt-2 border-t border-card-border space-y-3">
                <p className={labelClasses}>Manager</p>
                <InfoRow label="Manager Name" value={member.managerName} />
                <InfoRow label="Manager Email" value={member.managerEmail} />
                <InfoRow label="Manager Phone" value={member.managerPhone} />
              </div>
            )}
            {(member.emergencyContactName || member.emergencyContactPhone) && (
              <div className="pt-2 border-t border-card-border space-y-3">
                <p className={labelClasses}>Emergency Contact</p>
                <InfoRow label="Name" value={member.emergencyContactName} />
                <InfoRow label="Phone" value={member.emergencyContactPhone} />
              </div>
            )}
          </div>
        </div>

        {/* Location */}
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Location
            </h2>
          </div>
          <div className="dashboard-card-body space-y-4">
            <InfoRow label="City" value={member.city} />
            <InfoRow label="State" value={member.state} />
            {!member.city && !member.state && (
              <p className="text-muted text-sm">No location on file.</p>
            )}
          </div>
        </div>
      </div>

      {/* Professional */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Professional
          </h2>
        </div>
        <div className="dashboard-card-body">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            <InfoRow label="Union Status" value={unionLabel} />
            {member.website && (
              <div>
                <p className={labelClasses}>Website</p>
                <a
                  href={member.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-steel hover:text-white text-sm transition-colors truncate block"
                >
                  {member.website}
                </a>
              </div>
            )}
            {member.imdbUrl && (
              <div>
                <p className={labelClasses}>IMDB</p>
                <a
                  href={member.imdbUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-steel hover:text-white text-sm transition-colors truncate block"
                >
                  {member.imdbUrl}
                </a>
              </div>
            )}
            <InfoRow
              label="Dietary Restrictions"
              value={member.dietaryRestrictions}
            />
            <InfoRow label="Allergies" value={member.allergies} />
            <InfoRow
              label="Previous Brand Work"
              value={member.previousBrandWork}
            />
            <InfoRow label="Tags" value={member.tags} />
            {member.rating != null && (
              <div>
                <p className={labelClasses}>Rating</p>
                <StarRating rating={member.rating} />
              </div>
            )}
          </div>
          {member.notes && (
            <div className="mt-4 pt-4 border-t border-card-border">
              <p className={labelClasses}>Notes</p>
              <p className="text-white text-sm whitespace-pre-wrap">
                {member.notes}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Physical / Wardrobe */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Physical / Wardrobe
          </h2>
        </div>
        <div className="dashboard-card-body">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5">
            <InfoRow label="Height" value={member.height} />
            <InfoRow label="Weight" value={member.weight} />
            <InfoRow label="Shirt Size" value={member.shirtSize} />
            <InfoRow label="Pant Size" value={member.pantSize} />
            <InfoRow label="Shoe Size" value={member.shoeSize} />
            <InfoRow label="Dress Size" value={member.dressSize} />
          </div>
          {!member.height &&
            !member.weight &&
            !member.shirtSize &&
            !member.pantSize &&
            !member.shoeSize &&
            !member.dressSize && (
              <p className="text-muted text-sm">No wardrobe data on file.</p>
            )}
        </div>
      </div>

      {/* Social Media */}
      {showSocial && (
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Social Media
            </h2>
          </div>
          <div className="dashboard-card-body">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <InfoRow
                label="Instagram"
                value={
                  member.instagramHandle ? `@${member.instagramHandle}` : null
                }
              />
              <InfoRow
                label="TikTok"
                value={member.tiktokHandle ? `@${member.tiktokHandle}` : null}
              />
              <InfoRow
                label="YouTube"
                value={member.youtubeHandle ? `@${member.youtubeHandle}` : null}
              />
              <InfoRow
                label="X (Twitter)"
                value={member.xHandle ? `@${member.xHandle}` : null}
              />
              <InfoRow label="Primary Platform" value={platformLabel} />
              <InfoRow
                label="Follower Count"
                value={
                  member.followerCount != null
                    ? member.followerCount.toLocaleString()
                    : null
                }
              />
              <InfoRow
                label="Engagement Rate"
                value={
                  member.engagementRate != null
                    ? `${member.engagementRate}%`
                    : null
                }
              />
              <InfoRow label="Content Niche" value={member.contentNiche} />
              <InfoRow
                label="Audience Demographics"
                value={member.audienceDemoSummary}
              />
              <InfoRow label="Content Style" value={member.contentStyle} />
              <InfoRow
                label="Preferred Formats"
                value={member.preferredFormats}
              />
              {member.mediaKitUrl && (
                <div>
                  <p className={labelClasses}>Media Kit</p>
                  <a
                    href={member.mediaKitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-steel hover:text-white text-sm transition-colors truncate block"
                  >
                    {member.mediaKitUrl}
                  </a>
                </div>
              )}
            </div>
            {member.hasOwnCrew && (
              <div className="mt-4 pt-4 border-t border-card-border">
                <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-2 py-0.5 rounded-full bg-[#4CAF50]/10 text-[#4CAF50]">
                  Has own crew / videographer
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Project History */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Project History
          </h2>
          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {member.projectCasts.length}
          </span>
        </div>
        <div className="dashboard-card-body">
          {member.projectCasts.length === 0 ? (
            <EmptyState
              title="Not booked on any project yet."
              detail="This is a read-only history. Bookings are made on the project, not on the person: open the job and add them on its Cast tab, with a role and a booking status. Every project they work then lists here with the deal and the dates, which is what you check before quoting them again."
              action={{
                label: "Projects",
                href: "/app/production/projects",
              }}
            />
          ) : (
            <div className="divide-y divide-card-border">
              {member.projectCasts.map((pc) => {
                const roleLabel = pc.roleType
                  ? roleTypeLabel(pc.roleType)
                  : null;
                return (
                  <div
                    key={pc.id}
                    className="py-3 flex items-center justify-between gap-4 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 space-y-1">
                      <Link
                        href={`/app/production/projects/${pc.projectId}`}
                        className="text-white text-sm hover:text-steel transition-colors font-semibold font-[family-name:var(--font-heading)] truncate block"
                      >
                        {pc.project.title}
                      </Link>
                      <div className="flex items-center gap-2 flex-wrap">
                        {pc.characterName && (
                          <span className="text-chrome text-xs">
                            {pc.characterName}
                          </span>
                        )}
                        {roleLabel && (
                          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                            {roleLabel}
                          </span>
                        )}
                        {pc._count.deliverables > 0 && (
                          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                            {pc._count.deliverables}{" "}
                            {pc._count.deliverables === 1
                              ? "deliverable"
                              : "deliverables"}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex-shrink-0">
                      <BookingStatusBadge status={pc.bookingStatus} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Edit Modal */}
      {showEditModal && (
        <EditModal
          member={member}
          onClose={() => setShowEditModal(false)}
          onSaved={(updated) => {
            setMember((prev) => (prev ? { ...prev, ...updated } : updated));
            setShowEditModal(false);
          }}
        />
      )}
    </AdminPaperPage>
  );
}
