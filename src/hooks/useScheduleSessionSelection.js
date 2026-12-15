import { useSyncExternalStore } from 'react';
import { getScheduleSessionSelection, subscribeScheduleSessionSelection } from '../utils/scheduleSessionSelection';

/** The clicked schedule session for `courseId` (or null), re-rendering when it changes. */
export default function useScheduleSessionSelection(courseId) {
  const selection = useSyncExternalStore(subscribeScheduleSessionSelection, getScheduleSessionSelection);
  return selection && selection.courseId === courseId ? selection : null;
}
