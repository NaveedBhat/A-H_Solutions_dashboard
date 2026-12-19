export const jioFiberOfferTitle = 'JioFiber Telecalling Offer Letter';
export const offerLetterTabs = [
  { key: 'offers', href: '#offers', label: 'Current offers' },
  { key: 'jiofiber-offer', href: '#offers?type=jiofiber', label: 'JioFiber' },
  { key: 'field-survey', href: '#offers?type=field-survey', label: 'Field Survey' },
  { key: 'political-survey-telecaller', href: '#offers?type=political-survey-telecaller', label: 'Political Survey' },
] as const;

export function offerLetterTab(section: string) {
  return offerLetterTabs.find(tab => tab.key === section);
}
