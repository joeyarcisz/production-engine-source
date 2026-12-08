/**
 * Title-only layout. The page in this folder is a client component, and Next
 * accepts a `metadata` export only from a server module, so this route's tab
 * name lives here. The layout returns its children untouched: it adds a route
 * segment boundary and nothing else, and it is NOT a loading.tsx, so it opens
 * no Suspense boundary and cannot flush a status line early
 * (tests/platform/authenticated-status-honesty.test.ts).
 */
export const metadata = { title: "Blog post preview · Production Engine" };

export default function BlogPostPreviewLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
