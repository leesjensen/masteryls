import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Settings as SettingsIcon, Search, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Contents from '../../contents.jsx';
import Settings from '../../settings.jsx';
import SearchCourse from '../../components/SearchCourse.jsx';
import Tabs from '../../components/Tabs.jsx';

function Sidebar({ courseOps, user, learningSession, editorVisible }) {
  const tabs = [
    // Labelled "Course": besides the topic outline it holds the section, Mastery, Schedule, Attendance,
    // and Terms & Sections. The id stays 'topics' so each user's saved tab selection still applies.
    { id: 'topics', label: 'Course', icon: BookOpen, visible: true },
    { id: 'search', label: 'Search', icon: Search, visible: true },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, visible: user && user.canManageCourse(learningSession.course.id) },
  ];
  const visibleTabs = useMemo(() => tabs.filter((tab) => tab.visible), [tabs]);
  const [display, setDisplay] = useState(() => {
    const selected = courseOps.getEnrollmentUiSettings(learningSession.course.id)?.selectedSidebarTab;
    return visibleTabs.some((tab) => tab.id === selected) ? selected : 'topics';
  });

  useEffect(() => {
    const selected = courseOps.getEnrollmentUiSettings(learningSession.course.id)?.selectedSidebarTab;
    const nextDisplay = visibleTabs.some((tab) => tab.id === selected) ? selected : visibleTabs[0]?.id || 'topics';
    setDisplay(nextDisplay);
  }, [courseOps, learningSession.course.id, user, editorVisible]);

  function handleTabChange(nextTab) {
    setDisplay(nextTab);
    courseOps.saveEnrollmentUiSettings(learningSession.course.id, { selectedSidebarTab: nextTab });
  }

  return (
    <div className="flex flex-col bg-white overflow-hidden w-full">
      <div className="flex items-center gap-1 bg-gray-50 pl-1.5">
        <SidebarToggle collapsed={false} onToggle={() => courseOps.toggleSidebar()} />
        <div className="min-w-0 flex-1">
          <Tabs tabs={tabs} active={display} onChange={handleTabChange} />
        </div>
      </div>
      <aside className="flex-1 overflow-auto">
        {display === 'topics' && <Contents courseOps={courseOps} learningSession={learningSession} editorVisible={editorVisible} />}
        {display === 'settings' && <Settings courseOps={courseOps} user={user} course={learningSession.course} />}
        {display === 'search' && <SearchCourse courseOps={courseOps} learningSession={learningSession} />}
      </aside>
    </div>
  );
}

// Collapses or expands the sidebar. Open, it sits at the top of the sidebar beside the tabs; collapsed,
// classroomView floats it at the top-left of the content. (It replaced the toolbar's toggle so the
// toolbar's left end can show the learner's section.)
export function SidebarToggle({ collapsed, onToggle, className = '' }) {
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button type="button" onClick={onToggle} title={label} aria-label={label} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-600 shadow-md transition-colors hover:border-blue-400 hover:text-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${className}`}>
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

export default Sidebar;
