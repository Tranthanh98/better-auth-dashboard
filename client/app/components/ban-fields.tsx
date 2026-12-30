import { Field } from "@/components/ui/field";
import { Select, Textarea } from "@/components/ui/input";

const DAY_SECONDS = 24 * 60 * 60;

export function readBanForm(form: FormData) {
  return {
    banReason: String(form.get("reason") ?? "").trim() || undefined,
    banExpiresIn: Number(form.get("days")) * DAY_SECONDS || undefined,
  };
}

export function BanFields({ hint }: { hint?: string }) {
  return (
    <>
      <Field
        label="Reason"
        hint={hint ?? "Saved with the ban. The user may see it."}
      >
        {(control) => <Textarea {...control} name="reason" />}
      </Field>
      <Field label="Duration">
        {(control) => (
          <Select {...control} name="days" defaultValue="0">
            <option value="0">Until unbanned</option>
            <option value="1">1 day</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
          </Select>
        )}
      </Field>
    </>
  );
}
