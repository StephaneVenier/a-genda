import { onSnapshot } from "firebase/firestore";
import type { DocumentData, DocumentReference, DocumentSnapshot, FirestoreError, Query, QuerySnapshot, SnapshotMetadata } from "firebase/firestore";

export function isConfirmedSnapshot(metadata: Pick<SnapshotMetadata, "fromCache" | "hasPendingWrites">) {
  // An up-to-date query can still contain an uncommitted local write.
  return !metadata.fromCache && !metadata.hasPendingWrites;
}

export function watchGroupDocument(
  ref: DocumentReference<DocumentData>,
  next: (snapshot: DocumentSnapshot) => void,
  failure: (error: FirestoreError) => void,
) {
  return onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
    if (isConfirmedSnapshot(snapshot.metadata)) next(snapshot);
  }, failure);
}

export function watchGroupCollection(
  ref: Query<DocumentData>,
  next: (snapshot: QuerySnapshot) => void,
  failure: (error: FirestoreError) => void,
) {
  return onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
    if (isConfirmedSnapshot(snapshot.metadata)) next(snapshot);
  }, failure);
}
