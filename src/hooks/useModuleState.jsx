import { useState, useEffect } from 'react';

function useModuleState(courseOps, course, currentTopic) {
  const [openModuleIndexes, setOpenModuleIndexes] = useState([]);

  const toggleModule = (index) => {
    const tocIndexes = openModuleIndexes.includes(index) ? openModuleIndexes.filter((i) => i !== index) : [...openModuleIndexes, index];
    courseOps.saveEnrollmentUiSettings(course.id, { tocIndexes });
    setOpenModuleIndexes(tocIndexes);
  };

  // Expand the given modules (never collapses any), e.g. so a highlighted topic is visible.
  const openModules = (indexes) => {
    const missing = (indexes || []).filter((index) => index >= 0 && !openModuleIndexes.includes(index));
    if (missing.length === 0) return;
    const tocIndexes = [...openModuleIndexes, ...missing];
    courseOps.saveEnrollmentUiSettings(course.id, { tocIndexes });
    setOpenModuleIndexes(tocIndexes);
  };

  useEffect(() => {
    const settings = courseOps.getEnrollmentUiSettings(course.id);
    if (currentTopic?.path) {
      const moduleIndex = course.moduleIndexOf(currentTopic.path);
      if (moduleIndex !== -1 && !settings.tocIndexes.includes(moduleIndex)) {
        settings.tocIndexes.push(moduleIndex);
        courseOps.saveEnrollmentUiSettings(course.id, { tocIndexes: settings.tocIndexes });
      }
    }
    setOpenModuleIndexes(settings.tocIndexes);
  }, [currentTopic, course]);

  return {
    openModuleIndexes,
    toggleModule,
    openModules,
  };
}

export default useModuleState;
