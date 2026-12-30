import { useNavigate, useParams } from "react-router";
import { OrganizationForm } from "@/components/organization-form";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { RequireOrganizations } from "@/components/require-organizations";
import { organizations } from "../../lib/dashboard-api";
import { useQuery } from "../../lib/hooks";

export default function EditOrganizationPage() {
  const { orgId } = useParams();
  return (
    <RequireOrganizations manage>
      {() => <EditOrganization key={orgId} orgId={orgId!} />}
    </RequireOrganizations>
  );
}

function EditOrganization({ orgId }: { orgId: string }) {
  const navigate = useNavigate();
  const { data, error, reload } = useQuery(orgId, () => organizations.get(orgId));
  const detailPath = `/organizations/${encodeURIComponent(orgId)}`;
  return (
    <div className="grid max-w-xl gap-4">
      <PageHeader
        title="Edit organization"
        back={{ to: detailPath, label: data?.name ?? "Organization" }}
      />
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      {data ? (
        <OrganizationForm
          initial={{ name: data.name, slug: data.slug, logo: data.logo ?? "" }}
          submitLabel="Save changes"
          cancelTo={detailPath}
          onSubmit={async ({ name, slug, logo }) => {
            await organizations.update(orgId, { name, slug, logo: logo || null });
            navigate(detailPath);
          }}
        />
      ) : (
        !error && <Loading />
      )}
    </div>
  );
}
