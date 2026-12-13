"use client";

import { useState } from "react";

import { HostSelect } from "@/components/host-select";
import type { HostOption } from "@/modules/access-log/hosts";

/**
 * The host field of a GET filter form: the same picker as in the filter bars,
 * with the choice carried in a hidden input so the form's button applies it.
 */
export function HostFilterField({
  name,
  value,
  options,
}: {
  name: string;
  value: string | null;
  options: HostOption[];
}) {
  const [host, setHost] = useState<string | null>(value);
  return (
    <>
      <input type="hidden" name={name} value={host ?? ""} />
      <HostSelect value={host} options={options} onChange={setHost} />
    </>
  );
}
