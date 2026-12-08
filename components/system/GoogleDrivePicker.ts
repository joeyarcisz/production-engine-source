"use client";

/**
 * The Google Picker, loaded on demand for the Google Drive row.
 *
 * Production Engine asks Google for drive.file, which shows it only the files
 * and folders the customer chooses here. The Picker needs three things: the
 * browser API key and Cloud project number (public values, set as
 * NEXT_PUBLIC_ env at build), and the workspace's own short-lived Google
 * access token, which the server hands back only to an owner or admin.
 */

export interface PickedDriveFile {
  id: string;
  name: string;
  mimeType: string;
}

interface PickerDoc {
  id?: string;
  name?: string;
  mimeType?: string;
}

interface PickerResponse {
  action?: string;
  docs?: PickerDoc[];
}

interface PickerNamespace {
  Action: { PICKED: string; CANCEL: string };
  ViewId: { DOCS: string };
  Feature: { MULTISELECT_ENABLED: string; SUPPORT_DRIVES: string };
  DocsView: new (viewId: string) => {
    setIncludeFolders(value: boolean): unknown;
    setSelectFolderEnabled(value: boolean): unknown;
    setMimeTypes(mimeTypes: string): unknown;
  };
  PickerBuilder: new () => PickerBuilder;
}

interface PickerBuilder {
  addView(view: unknown): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(appId: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  setCallback(callback: (data: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(value: boolean): void };
}

type PickerWindow = Window & {
  gapi?: { load(name: string, callback: () => void): void };
  google?: { picker?: PickerNamespace };
};

/**
 * Google serves the Picker from docs.google.com inside our page, and it needs
 * the customer's Google sign in cookie there. Safari blocks cookies for a site
 * embedded in another site, so the Picker shows "Can't access your Google
 * Account" even when the customer is signed in and Drive is connected. Google
 * documents no setting on our side that changes this, and a popup on our own
 * origin still embeds the same frame. So in Safari we say so plainly.
 */
export function isSafariBrowser(userAgent: string): boolean {
  return (
    /Safari\//.test(userAgent) &&
    !/(Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|Firefox)\//.test(userAgent)
  );
}

export const SAFARI_DRIVE_PICKER_NOTE =
  "Safari blocks Google's file chooser from reading your Google sign in, so it may say it can't access your account. To choose files, open this page in Chrome or Firefox, or in Safari turn off Settings, Privacy, Prevent cross-site tracking, then try again.";

const PICKER_SCRIPT_SRC = "https://apis.google.com/js/api.js";

export function drivePickerConfig(): { apiKey: string; appId: string } | null {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY?.trim();
  const appId = process.env.NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER?.trim();
  return apiKey && appId ? { apiKey, appId } : null;
}

let pickerLoad: Promise<PickerNamespace> | null = null;

function loadPicker(): Promise<PickerNamespace> {
  if (pickerLoad) return pickerLoad;
  pickerLoad = new Promise<PickerNamespace>((resolve, reject) => {
    const win = window as PickerWindow;
    const ready = () => {
      if (!win.gapi) {
        reject(new Error("Google Drive could not be opened"));
        return;
      }
      win.gapi.load("picker", () => {
        if (win.google?.picker) resolve(win.google.picker);
        else reject(new Error("Google Drive could not be opened"));
      });
    };
    if (win.gapi) {
      ready();
      return;
    }
    const script = document.createElement("script");
    script.src = PICKER_SCRIPT_SRC;
    script.async = true;
    script.onload = ready;
    script.onerror = () => reject(new Error("Google Drive could not be opened"));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    pickerLoad = null;
    throw error;
  });
  return pickerLoad;
}

async function fetchPickerToken(): Promise<string> {
  const response = await fetch("/api/system/integrations/google_drive/picker", {
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as {
    accessToken?: unknown;
    error?: unknown;
  };
  if (!response.ok || typeof body.accessToken !== "string") {
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Google Drive could not be opened. Try again.",
    );
  }
  return body.accessToken;
}

const SPREADSHEET_MIMES = [
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

/**
 * Open the Picker. Resolves with the chosen files and folders, or an empty
 * list when the customer closes it without choosing. `spreadsheet` narrows it
 * to one Google Sheet or .xlsx, for a budget import.
 */
export async function openDrivePicker(
  options: { spreadsheet?: boolean } = {},
): Promise<PickedDriveFile[]> {
  const config = drivePickerConfig();
  if (!config) throw new Error("Choosing Drive files is not set up yet.");
  const [picker, token] = await Promise.all([loadPicker(), fetchPickerToken()]);
  return new Promise<PickedDriveFile[]>((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS);
    if (options.spreadsheet) {
      view.setMimeTypes(SPREADSHEET_MIMES);
    } else {
      view.setIncludeFolders(true);
      view.setSelectFolderEnabled(true);
    }
    const builder = new picker.PickerBuilder().addView(view);
    if (!options.spreadsheet) builder.enableFeature(picker.Feature.MULTISELECT_ENABLED);
    builder
      .enableFeature(picker.Feature.SUPPORT_DRIVES)
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setTitle(options.spreadsheet ? "Choose a budget sheet" : "Choose Drive files or folders")
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          resolve(
            (data.docs ?? [])
              .filter((doc): doc is Required<PickerDoc> =>
                Boolean(doc.id && doc.name !== undefined && doc.mimeType),
              )
              .map((doc) => ({
                id: doc.id,
                name: doc.name,
                mimeType: doc.mimeType,
              })),
          );
        } else if (data.action === picker.Action.CANCEL) {
          resolve([]);
        }
      })
      .build()
      .setVisible(true);
  });
}
