// The text that tells a learner which course section they're in. Section names repeat across terms
// ("Section 1 online" in both Fall and Winter) and some don't say what they are ("Schedule"), so the
// label leads with the term. Pure so it is unit-tested; used by the classroom TOC and dashboard card.

// Returns { sectionTitle, termTitle, text } for the enrollment's section, or null when the learner has
// no section (an unsectioned course, or staff) or the section can't be found.
export function learnerSectionLabel({ sectionId, sections = [], terms = [] } = {}) {
  if (!sectionId) return null;
  const section = (sections || []).find((candidate) => String(candidate?.id) === String(sectionId));
  if (!section) return null;
  const sectionTitle = String(section.title || '').trim() || 'Unnamed section';
  const term = section.termId ? (terms || []).find((candidate) => String(candidate?.id) === String(section.termId)) : null;
  const termTitle = String(term?.title || '').trim() || null;
  // Skip the term when the section's own name already includes it ("Fall 2026 MW" in Fall 2026).
  const showTerm = termTitle && !sectionTitle.toLowerCase().includes(termTitle.toLowerCase());
  return { sectionTitle, termTitle, text: showTerm ? `${termTitle} · ${sectionTitle}` : sectionTitle };
}
