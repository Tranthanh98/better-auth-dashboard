import { useNavigate } from "react-router";
import { OrganizationForm } from "@/components/organization-form";
import { PageHeader } from "@/components/page";
import { RequireOrganizations } from "@/components/require-organizations";
import { useAccess } from "../../contexts/auth-context";
import { organizationApi } from "../../lib/auth-client";
import { organizations, unwrap } from "../../lib/dashboard-api";
import { getErrorMessage } from "../../lib/hooks";

export default function CreateOrganizationPage() {
  const navigate = useNavigate();
  const { customFields } = useAccess();
  const orgFields = customFields.organization;
  const dateFields = new Set(
    orgFields
      .filter((field) => field.type === "date")
      .map((field) => field.name)
  );
  return (
    <RequireOrganizations manage>
      {() => (
        <div className="grid max-w-xl gap-4">
          <PageHeader
            title="Create organization"
            back={{ to: "/organizations", label: "Organizations" }}
          />
          <OrganizationForm
            customFields={orgFields}
            submitLabel="Create organization"
            cancelTo="/organizations"
            onSubmit={async ({
              name,
              slug,
              logo,
              customFields: fields = {},
            }) => {
              const checked =
                orgFields.length > 0
                  ? (await organizations.checkFields(fields)).fields
                  : {};
              // Better Auth's /organization/create rejects ISO strings for date
              // fields and strips `input: false` fields; those are saved right after.
              const directFields = Object.fromEntries(
                Object.entries(checked).filter(([key]) => !dateFields.has(key))
              );
              const organization = await unwrap(
                organizationApi.create({
                  name,
                  slug,
                  logo: logo || undefined,
                  // The dashboard shares its session with the app.
                  keepCurrentActiveOrganization: true,
                  ...directFields,
                } as Parameters<typeof organizationApi.create>[0])
              );
              const record = organization as Record<string, unknown>;
              const remaining = Object.fromEntries(
                Object.entries(checked).filter(
                  ([key, value]) =>
                    dateFields.has(key) ||
                    JSON.stringify(record[key] ?? null) !==
                      JSON.stringify(value)
                )
              );
              let warning: string | undefined;
              if (Object.keys(remaining).length > 0) {
                try {
                  await organizations.update(organization.id, {
                    customFields: remaining,
                  });
                } catch (error) {
                  warning = `Organization created, but some custom fields could not be saved: ${getErrorMessage(error)}`;
                }
              }
              navigate(
                `/organizations/${encodeURIComponent(organization.id)}`,
                {
                  state: warning ? { warning } : undefined,
                }
              );
            }}
          />
        </div>
      )}
    </RequireOrganizations>
  );
}
