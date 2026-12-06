"use client";

import { useContext } from "react";
import { GroupsContext } from "../providers/GroupsProvider";

export function useGroups() {
  return useContext(GroupsContext);
}
