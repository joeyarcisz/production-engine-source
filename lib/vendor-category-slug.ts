/**
 * The slug a vendor category gets from its name.
 *
 * `VendorCategory.slug` is what `/app/vendors?category=` filters on, and it is
 * unique per tenant. Nothing in this product has ever asked a producer to type
 * one: the create form derives it from the name, and rename does the same, so
 * a category renamed from "Camrea" to "Camera" does not keep filtering under
 * the typo.
 *
 * The route's regex is /^[a-z0-9]+(?:-[a-z0-9]+)*$/, so a name of only
 * punctuation produces an empty string here and the caller has to say so
 * rather than send a body the route will reject with a regex message.
 */
export function vendorCategorySlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
