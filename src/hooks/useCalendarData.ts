"use client";

import { useEffect, useState } from "react";
import { collection, limit, orderBy, query, Timestamp, where } from "firebase/firestore";
import { getFirebase } from "../lib/firebase";
import { watchGroupCollection } from "../services/groupSnapshots";
import type { CalendarEvent, FamilyProfile } from "../lib/calendarModel";
import { expandEvents, resultLimit } from "../lib/recurrence";
import type { Series } from "../lib/recurrence";
import type { CustomCategory } from "../lib/calendarCategories";

export function useCalendarData(groupId: string, start?: number, end?: number) {
  const [profiles, setProfiles] = useState<{ groupId: string; items: FamilyProfile[]; error: boolean }>();
  const [events, setEvents] = useState<{ key: string; items: CalendarEvent[]; error: boolean; incomplete?: boolean }>();
  const [categories, setCategories] = useState<{ groupId: string; items: CustomCategory[]; error: boolean }>();
  const key = `${groupId}:${start}:${end}`;
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId) return;
    return watchGroupCollection(collection(firebase.db, "groups", groupId, "familyProfiles"), (snapshot) => {
      setProfiles({ groupId, items: snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as FamilyProfile), error: false });
    }, () => setProfiles({ groupId, items: [], error: true }));
  }, [groupId]);
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId || start === undefined || end === undefined) return;
    const windowQuery = query(collection(firebase.db, "groups", groupId, "events"),
      where("endAt", ">", Timestamp.fromMillis(start)), where("startAt", "<", Timestamp.fromMillis(end)),
      orderBy("endAt"), orderBy("startAt"), limit(resultLimit + 1));
    return watchGroupCollection(windowQuery, (snapshot) => {
      const docs = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as CalendarEvent &
        { series?: Series<Omit<CalendarEvent, "id">> });
      setEvents({ key, ...expandEvents(docs, start, end, Timestamp.fromMillis), error: false });
    }, () => setEvents({ key, items: [], error: true }));
  }, [groupId, start, end, key]);
  const agenda = start !== undefined && end !== undefined;
  useEffect(() => {
    const firebase = getFirebase();
    if (!firebase || !groupId || !agenda) return;
    return watchGroupCollection(collection(firebase.db, "groups", groupId, "calendarCategories"), (snapshot) => {
      setCategories({ groupId, items: snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as CustomCategory)
        .sort((a, b) => a.name.localeCompare(b.name, "fr")), error: false });
    }, () => setCategories({ groupId, items: [], error: true }));
  }, [groupId, agenda]);
  return {
    profiles: profiles?.groupId === groupId ? profiles : undefined,
    events: events?.key === key ? events : undefined,
    customCategories: categories?.groupId === groupId ? categories : undefined,
  };
}
