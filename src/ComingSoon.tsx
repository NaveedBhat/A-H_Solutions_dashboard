import { ArrowLeft, Hourglass } from 'lucide-react';

export function ComingSoon({ title, showOverviewLink }: { title: string; showOverviewLink: boolean }) {
  return <section className="panel coming-soon" role="status">
    <span className="empty-icon large" aria-hidden="true"><Hourglass size={26}/></span>
    <p className="eyebrow">In progress</p>
    <h2>{title} is coming soon</h2>
    <p>We are finishing this section. It will open here as soon as it is ready, and nothing needs to be done on your side.</p>
    {showOverviewLink && <a className="button" href="#overview"><ArrowLeft size={16}/> Back to overview</a>}
  </section>;
}
