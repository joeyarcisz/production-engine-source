"use client";

import { useState, type FormEvent } from "react";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { UNION_STATUS_CONFIG, SOCIAL_PLATFORM_CONFIG } from "@/lib/cast-types";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

interface FormState {
  // Contact Info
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
  // Location
  city: string;
  state: string;
  // Role & Professional
  isInfluencer: boolean;
  unionStatus: string;
  website: string;
  imdbUrl: string;
  dietaryRestrictions: string;
  allergies: string;
  tags: string;
  notes: string;
  // Physical / Wardrobe
  photoUrl: string;
  height: string;
  weight: string;
  shirtSize: string;
  pantSize: string;
  shoeSize: string;
  dressSize: string;
  // Social Media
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
  // Influencer Details
  previousBrandWork: string;
}

const INITIAL: FormState = {
  name: "",
  email: "",
  phone: "",
  agentName: "",
  agentEmail: "",
  agentPhone: "",
  managerName: "",
  managerEmail: "",
  managerPhone: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  city: "",
  state: "",
  isInfluencer: false,
  unionStatus: "NON_UNION",
  website: "",
  imdbUrl: "",
  dietaryRestrictions: "",
  allergies: "",
  tags: "",
  notes: "",
  photoUrl: "",
  height: "",
  weight: "",
  shirtSize: "",
  pantSize: "",
  shoeSize: "",
  dressSize: "",
  instagramHandle: "",
  tiktokHandle: "",
  youtubeHandle: "",
  xHandle: "",
  primaryPlatform: "",
  followerCount: "",
  engagementRate: "",
  contentNiche: "",
  audienceDemoSummary: "",
  contentStyle: "",
  preferredFormats: "",
  mediaKitUrl: "",
  hasOwnCrew: false,
  previousBrandWork: "",
};

type Status = "idle" | "sending" | "sent" | "error";

export default function NewCastMemberForm() {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(INITIAL);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");

  const isInfluencerRole = form.isInfluencer;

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
    setStatus("sending");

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
      notes: form.notes.trim() || null,
      photoUrl: form.photoUrl.trim() || null,
      height: form.height.trim() || null,
      weight: form.weight.trim() || null,
      shirtSize: form.shirtSize.trim() || null,
      pantSize: form.pantSize.trim() || null,
      shoeSize: form.shoeSize.trim() || null,
      dressSize: form.dressSize.trim() || null,
      instagramHandle: isInfluencerRole
        ? form.instagramHandle.trim() || null
        : null,
      tiktokHandle: isInfluencerRole ? form.tiktokHandle.trim() || null : null,
      youtubeHandle: isInfluencerRole
        ? form.youtubeHandle.trim() || null
        : null,
      xHandle: isInfluencerRole ? form.xHandle.trim() || null : null,
      primaryPlatform: isInfluencerRole ? form.primaryPlatform || null : null,
      followerCount:
        isInfluencerRole && form.followerCount
          ? Number(form.followerCount)
          : null,
      engagementRate:
        isInfluencerRole && form.engagementRate
          ? Number(form.engagementRate)
          : null,
      contentNiche: isInfluencerRole ? form.contentNiche.trim() || null : null,
      audienceDemoSummary: isInfluencerRole
        ? form.audienceDemoSummary.trim() || null
        : null,
      contentStyle: isInfluencerRole ? form.contentStyle.trim() || null : null,
      preferredFormats: isInfluencerRole
        ? form.preferredFormats.trim() || null
        : null,
      mediaKitUrl: isInfluencerRole ? form.mediaKitUrl.trim() || null : null,
      hasOwnCrew: isInfluencerRole ? form.hasOwnCrew : false,
      previousBrandWork: isInfluencerRole
        ? form.previousBrandWork.trim() || null
        : null,
    };

    try {
      const res = await fetch("/api/production/cast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The cast member could not be created. Try again.",
          ),
        );
      }

      const created = await res.json();
      setStatus("sent");
      router.push(`/app/production/cast/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The cast member could not be created. Try again.",
        ),
      );
      setStatus("error");
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  return (
    <AdminPaperPage width="narrow">
      {/* Page header */}
      <div className="flex items-center justify-between">
        <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          New Cast Member
        </h1>
        <Link
          href="/app/production/cast"
          className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
        >
          Cancel
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 max-w-3xl">
        {/* ── 1. Contact Info ── */}
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <details open className="space-y-5">
            <summary className="form-band">Contact Info</summary>

            {/* Name (required) */}
            <div>
              <ProjectPersonSearchField
                id="name"
                label="Name *"
                value={form.name}
                onChange={(v) => setForm((f) => ({ ...f, name: v }))}
                onSelect={(person) =>
                  setForm((f) => ({ ...f, name: person.displayName }))
                }
                inputClassName={inputClasses}
                labelClassName={labelClasses}
                placeholder="e.g. Jake Miller"
                required={true}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="email" className={labelClasses}>
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={set("email")}
                  className={inputClasses}
                  placeholder="talent@example.com"
                />
              </div>
              <div>
                <label htmlFor="phone" className={labelClasses}>
                  Phone
                </label>
                <input
                  id="phone"
                  type="tel"
                  value={form.phone}
                  onChange={set("phone")}
                  className={inputClasses}
                  placeholder="(555) 000-0000"
                />
              </div>
            </div>

            </details>

            <details className="space-y-5">
            <summary className="form-band">Representation</summary>
            {/* Agent */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <ProjectPersonSearchField
                  id="agentName"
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
                <label htmlFor="agentEmail" className={labelClasses}>
                  Agent Email
                </label>
                <input
                  id="agentEmail"
                  type="email"
                  value={form.agentEmail}
                  onChange={set("agentEmail")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="agentPhone" className={labelClasses}>
                  Agent Phone
                </label>
                <input
                  id="agentPhone"
                  type="tel"
                  value={form.agentPhone}
                  onChange={set("agentPhone")}
                  className={inputClasses}
                />
              </div>
            </div>

            {/* Manager */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <ProjectPersonSearchField
                  id="managerName"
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
                <label htmlFor="managerEmail" className={labelClasses}>
                  Manager Email
                </label>
                <input
                  id="managerEmail"
                  type="email"
                  value={form.managerEmail}
                  onChange={set("managerEmail")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="managerPhone" className={labelClasses}>
                  Manager Phone
                </label>
                <input
                  id="managerPhone"
                  type="tel"
                  value={form.managerPhone}
                  onChange={set("managerPhone")}
                  className={inputClasses}
                />
              </div>
            </div>

            </details>

            <details className="space-y-5">
            <summary className="form-band">Emergency contact</summary>
            {/* Emergency */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <ProjectPersonSearchField
                  id="emergencyContactName"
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
                <label htmlFor="emergencyContactPhone" className={labelClasses}>
                  Emergency Phone
                </label>
                <input
                  id="emergencyContactPhone"
                  type="tel"
                  value={form.emergencyContactPhone}
                  onChange={set("emergencyContactPhone")}
                  className={inputClasses}
                />
              </div>
            </div>
            </details>
          </div>
        </div>

        {/* ── 2. Location ── */}
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <details className="space-y-5">
            <summary className="form-band">Location</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="city" className={labelClasses}>
                  City
                </label>
                <input
                  id="city"
                  type="text"
                  value={form.city}
                  onChange={set("city")}
                  className={inputClasses}
                  placeholder="Dallas"
                />
              </div>
              <div>
                <label htmlFor="state" className={labelClasses}>
                  State
                </label>
                <input
                  id="state"
                  type="text"
                  value={form.state}
                  onChange={set("state")}
                  className={inputClasses}
                  placeholder="TX"
                />
              </div>
            </div>
            </details>
          </div>
        </div>

        {/* ── 3. Role & Professional ── */}
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <details className="space-y-5">
            <summary className="form-band">Role &amp; Professional</summary>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="unionStatus" className={labelClasses}>
                  Union Status
                </label>
                <select
                  id="unionStatus"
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
                <label htmlFor="website" className={labelClasses}>
                  Website
                </label>
                <input
                  id="website"
                  type="url"
                  value={form.website}
                  onChange={set("website")}
                  className={inputClasses}
                  placeholder="https://..."
                />
              </div>
              <div>
                <label htmlFor="imdbUrl" className={labelClasses}>
                  IMDB URL
                </label>
                <input
                  id="imdbUrl"
                  type="url"
                  value={form.imdbUrl}
                  onChange={set("imdbUrl")}
                  className={inputClasses}
                  placeholder="https://imdb.com/name/..."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="dietaryRestrictions" className={labelClasses}>
                  Dietary Restrictions
                </label>
                <input
                  id="dietaryRestrictions"
                  type="text"
                  value={form.dietaryRestrictions}
                  onChange={set("dietaryRestrictions")}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="allergies" className={labelClasses}>
                  Allergies
                </label>
                <input
                  id="allergies"
                  type="text"
                  value={form.allergies}
                  onChange={set("allergies")}
                  className={inputClasses}
                />
              </div>
            </div>

            <div>
              <label htmlFor="tags" className={labelClasses}>
                Tags
              </label>
              <input
                id="tags"
                type="text"
                value={form.tags}
                onChange={set("tags")}
                className={inputClasses}
                placeholder="comma-separated: athletic, spokesperson, bilingual"
              />
            </div>

            <div>
              <label htmlFor="notes" className={labelClasses}>
                Notes
              </label>
              <textarea
                id="notes"
                value={form.notes}
                onChange={set("notes")}
                rows={3}
                className={inputClasses}
                placeholder="Internal notes..."
              />
            </div>
            </details>
          </div>
        </div>

        {/* ── 4. Physical / Wardrobe ── */}
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <details className="space-y-5">
            <summary className="form-band">Physical / Wardrobe</summary>

            <div>
              <label htmlFor="photoUrl" className={labelClasses}>
                Photo URL
              </label>
              <input
                id="photoUrl"
                type="url"
                value={form.photoUrl}
                onChange={set("photoUrl")}
                className={inputClasses}
                placeholder="https://..."
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="height" className={labelClasses}>
                  Height
                </label>
                <input
                  id="height"
                  type="text"
                  value={form.height}
                  onChange={set("height")}
                  className={inputClasses}
                  placeholder={`5'10"`}
                />
              </div>
              <div>
                <label htmlFor="weight" className={labelClasses}>
                  Weight
                </label>
                <input
                  id="weight"
                  type="text"
                  value={form.weight}
                  onChange={set("weight")}
                  className={inputClasses}
                  placeholder="175 lbs"
                />
              </div>
              <div>
                <label htmlFor="shirtSize" className={labelClasses}>
                  Shirt Size
                </label>
                <input
                  id="shirtSize"
                  type="text"
                  value={form.shirtSize}
                  onChange={set("shirtSize")}
                  className={inputClasses}
                  placeholder="M"
                />
              </div>
              <div>
                <label htmlFor="pantSize" className={labelClasses}>
                  Pant Size
                </label>
                <input
                  id="pantSize"
                  type="text"
                  value={form.pantSize}
                  onChange={set("pantSize")}
                  className={inputClasses}
                  placeholder="32x32"
                />
              </div>
              <div>
                <label htmlFor="shoeSize" className={labelClasses}>
                  Shoe Size
                </label>
                <input
                  id="shoeSize"
                  type="text"
                  value={form.shoeSize}
                  onChange={set("shoeSize")}
                  className={inputClasses}
                  placeholder="10.5"
                />
              </div>
              <div>
                <label htmlFor="dressSize" className={labelClasses}>
                  Dress Size
                </label>
                <input
                  id="dressSize"
                  type="text"
                  value={form.dressSize}
                  onChange={set("dressSize")}
                  className={inputClasses}
                  placeholder="6"
                />
              </div>
            </div>
            </details>
          </div>
        </div>

        {/* ── 5. Social Media (influencer roles only) ── */}
        {isInfluencerRole && (
          <div className="dashboard-card">
            <div className="dashboard-card-body">
              <details className="space-y-5">
              <summary className="form-band">Social Media</summary>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="instagramHandle" className={labelClasses}>
                    Instagram Handle
                  </label>
                  <input
                    id="instagramHandle"
                    type="text"
                    value={form.instagramHandle}
                    onChange={set("instagramHandle")}
                    className={inputClasses}
                    placeholder="jakemlifestyle"
                  />
                </div>
                <div>
                  <label htmlFor="tiktokHandle" className={labelClasses}>
                    TikTok Handle
                  </label>
                  <input
                    id="tiktokHandle"
                    type="text"
                    value={form.tiktokHandle}
                    onChange={set("tiktokHandle")}
                    className={inputClasses}
                    placeholder="jakemlifestyle"
                  />
                </div>
                <div>
                  <label htmlFor="youtubeHandle" className={labelClasses}>
                    YouTube Handle
                  </label>
                  <input
                    id="youtubeHandle"
                    type="text"
                    value={form.youtubeHandle}
                    onChange={set("youtubeHandle")}
                    className={inputClasses}
                    placeholder="@jakemlifestyle"
                  />
                </div>
                <div>
                  <label htmlFor="xHandle" className={labelClasses}>
                    X (Twitter) Handle
                  </label>
                  <input
                    id="xHandle"
                    type="text"
                    value={form.xHandle}
                    onChange={set("xHandle")}
                    className={inputClasses}
                    placeholder="jakemlifestyle"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="primaryPlatform" className={labelClasses}>
                    Primary Platform
                  </label>
                  <select
                    id="primaryPlatform"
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
                  <label htmlFor="followerCount" className={labelClasses}>
                    Follower Count
                  </label>
                  <input
                    id="followerCount"
                    type="number"
                    min="0"
                    value={form.followerCount}
                    onChange={set("followerCount")}
                    className={inputClasses}
                    placeholder="450000"
                  />
                </div>
                <div>
                  <label htmlFor="engagementRate" className={labelClasses}>
                    Engagement Rate (%)
                  </label>
                  <input
                    id="engagementRate"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={form.engagementRate}
                    onChange={set("engagementRate")}
                    className={inputClasses}
                    placeholder="3.2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contentNiche" className={labelClasses}>
                    Content Niche
                  </label>
                  <input
                    id="contentNiche"
                    type="text"
                    value={form.contentNiche}
                    onChange={set("contentNiche")}
                    className={inputClasses}
                    placeholder="Outdoor / Lifestyle"
                  />
                </div>
                <div>
                  <label htmlFor="contentStyle" className={labelClasses}>
                    Content Style
                  </label>
                  <input
                    id="contentStyle"
                    type="text"
                    value={form.contentStyle}
                    onChange={set("contentStyle")}
                    className={inputClasses}
                    placeholder="Cinematic, storytelling"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="audienceDemoSummary" className={labelClasses}>
                  Audience Demo Summary
                </label>
                <input
                  id="audienceDemoSummary"
                  type="text"
                  value={form.audienceDemoSummary}
                  onChange={set("audienceDemoSummary")}
                  className={inputClasses}
                  placeholder="25-34 M, 60% US"
                />
              </div>

              <div>
                <label htmlFor="preferredFormats" className={labelClasses}>
                  Preferred Formats
                </label>
                <input
                  id="preferredFormats"
                  type="text"
                  value={form.preferredFormats}
                  onChange={set("preferredFormats")}
                  className={inputClasses}
                  placeholder="Reels, Stories"
                />
              </div>

              <div>
                <label htmlFor="mediaKitUrl" className={labelClasses}>
                  Media Kit URL
                </label>
                <input
                  id="mediaKitUrl"
                  type="url"
                  value={form.mediaKitUrl}
                  onChange={set("mediaKitUrl")}
                  className={inputClasses}
                  placeholder="https://..."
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
            </div>
          </div>
        )}

        {/* ── 6. Influencer Details (brand work: influencer roles only) ── */}
        {isInfluencerRole && (
          <div className="dashboard-card">
            <div className="dashboard-card-body">
              <details className="space-y-5">
              <summary className="form-band">Influencer Details</summary>
              <div>
                <label htmlFor="previousBrandWork" className={labelClasses}>
                  Previous Brand Work
                </label>
                <textarea
                  id="previousBrandWork"
                  value={form.previousBrandWork}
                  onChange={set("previousBrandWork")}
                  rows={4}
                  className={inputClasses}
                  placeholder="List past brand partnerships, campaigns, and notable work..."
                />
              </div>
              </details>
            </div>
          </div>
        )}

        {/* Error */}
        {status === "error" && error && (
          <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {error}
          </p>
        )}

        {/* Actions */}
        <div className="flex items-center gap-3 pb-8">
          <button
            type="submit"
            disabled={status === "sending" || status === "sent"}
            className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {status === "sending" ? "Creating..." : "Create Cast Member"}
          </button>
          <Link
            href="/app/production/cast"
            className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
          >
            Cancel
          </Link>
        </div>
      </form>
    </AdminPaperPage>
  );
}

