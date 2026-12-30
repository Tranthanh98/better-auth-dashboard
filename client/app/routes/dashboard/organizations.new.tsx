import { useNavigate } from "react-router";
import { OrganizationForm } from "@/components/organization-form";
import { PageHeader } from "@/components/page";
import { RequireOrganizations } from "@/components/require-organizations";
import { organizationApi } from "../../lib/auth-client";
import { unwrap } from "../../lib/dashboard-api";

export default function CreateOrganizationPage() {
  const navigate = useNavigate();
  return (
    <RequireOrganizations manage>
      {() => (
        <div className="grid max-w-xl gap-4">
          <PageHeader
            title="Create organization"
            back={{ to: "/organizations", label: "Organizations" }}
          />
          <OrganizationForm
            submitLabel="Create organization"
            cancelTo="/organizations"
            onSubmit={async ({ name, slug, logo }) => {
              const organization = await unwrap(
                organizationApi.create({
                  name,
                  slug,
                  logo: logo || undefined,
                  // The dashboard shares its session with the app.
                  keepCurrentActiveOrganization: true,
                })
              );
              navigate(`/organizations/${encodeURIComponent(organization.id)}`);
            }}
          />
        </div>
      )}
    </RequireOrganizations>
  );
}
