import { prisma } from "@/lib/prisma";
import Link from "next/link";
import NewCategoryForm from "@/components/admin/NewCategoryForm";
import VendorCategoryActions from "@/components/admin/VendorCategoryActions";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Vendor categories · Production Engine" };

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const categories = await runPageInTenantScope(() => prisma.vendorCategory.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { vendors: true } } },
  }));
  if (!categories) redirect("/sign-in");

  return (
    <AdminPaperPage width="standard">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Vendor categories
          </h1>
          <p className="text-xs text-muted mt-1">
            Grouping used for filters and preferred-rate history.
          </p>
        </div>
        <Link
          href="/app/vendors"
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel"
        >
          Back to directory
        </Link>
      </header>

      <section className="mb-6">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          New category
        </h2>
        <NewCategoryForm />
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Existing
        </h2>
        {categories.length === 0 ? (
          <EmptyState
            title="No vendor categories yet."
            detail="A category is the lane a vendor is filed under: camera, grip, post, and so on. It drives the category filter on the vendor directory and it is how preferred-rate history is grouped, so name the lanes you actually book. Add the first one with the form above."
          />
        ) : (
          <div className="border border-card-border rounded-md bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-chrome border-b border-card-border">
                  <th scope="col" className="py-2 px-4">Name</th>
                  <th scope="col">Short name</th>
                  <th scope="col">Description</th>
                  <th scope="col">Vendors</th>
                  <th scope="col" className="pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.id} className="border-b border-card-border last:border-0 align-top">
                    <td className="py-2 px-4 text-steel">{c.name}</td>
                    <td className="text-muted">{c.slug}</td>
                    <td className="text-muted">{c.description ?? ""}</td>
                    <td className="text-muted">{c._count.vendors}</td>
                    <td className="pr-4 py-2">
                      <VendorCategoryActions
                        categoryId={c.id}
                        name={c.name}
                        description={c.description}
                        vendorCount={c._count.vendors}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminPaperPage>
  );
}
