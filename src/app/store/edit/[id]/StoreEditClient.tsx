"use client";

import { CSS_VARIABLES } from "@/lib/constants";
import {
  StoreEditForm,
  type StoreEditInitial,
} from "@/components/store/StoreEditForm";

export function StoreEditClient({
  initial,
  token,
}: {
  initial: StoreEditInitial;
  token: string | null;
}) {
  return <StoreEditForm storeId={initial.id} token={token} initial={initial} canChangePin stickyTop={CSS_VARIABLES.HEADER_PADDING} />;
}
