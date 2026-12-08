/**
 * Is a location agreement on file for this project?
 *
 * Two surfaces asked this question and both answered it by searching uploaded
 * project files for a category of RELEASE_LOCATION or a filename matching
 * /location.*agreement/i. Neither looked at `LocationAgreement`, which is the
 * model the Locations tab writes when a producer records an agreement against
 * a location and marks it Signed.
 *
 * So the product had two answers to one question. A producer who used the
 * Locations tab as designed never cleared the readiness gate and carried
 * "Location agreement is not on file yet" to the shoot, while anyone who
 * dragged in a file named "location agreement DRAFT do not use.pdf" cleared
 * both. One shared predicate, so a third surface cannot invent a third answer.
 */
import type { ProjectCommandState } from "./types";

/** A recorded agreement counts once it is signed. Draft and sent are not one. */
export const SIGNED_AGREEMENT_STATUS = "SIGNED";

/** The filename convention that satisfied this before the model was consulted. */
export const LOCATION_AGREEMENT_FILENAME = /location.*agreement/i;

export function hasSignedLocationAgreement(
  state: Pick<ProjectCommandState, "projectLocations">,
): boolean {
  return state.projectLocations.some((projectLocation) =>
    projectLocation.location.agreements.some(
      (agreement) => agreement.status.toUpperCase() === SIGNED_AGREEMENT_STATUS,
    ),
  );
}

export function hasLocationAgreementFile(
  state: Pick<ProjectCommandState, "files">,
): boolean {
  return state.files.some(
    (file) =>
      file.category === "RELEASE_LOCATION" ||
      LOCATION_AGREEMENT_FILENAME.test(file.fileName),
  );
}

/**
 * Either route satisfies it.
 *
 * The file check stays because workspaces have been clearing this gate that
 * way since before the Locations tab existed, and taking it away would tell
 * them their paperwork disappeared.
 */
export function locationAgreementOnFile(
  state: Pick<ProjectCommandState, "projectLocations" | "files">,
): boolean {
  return hasSignedLocationAgreement(state) || hasLocationAgreementFile(state);
}
