import { Link, useSearchParams } from 'react-router-dom';
import { ClassMeetingLinks } from '../components/ClassMeetingLinks';

export function ScheduleLinksPage() {
  const [params] = useSearchParams();
  const event = params.get('event') ?? '';
  const course = params.get('course') ?? '';
  return <div className="page schedule-page">
    <h1>Online meeting links</h1>
    <div className="row-actions"><Link className="button" to={event ? '/calendar/event/' + encodeURIComponent(event) : '/calendar/my-schedule'}>{event ? 'Back to class meeting' : 'Back to My Schedule'}</Link></div>
    <ClassMeetingLinks key={event + '|' + course} eventId={event} courseId={course} />
  </div>;
}
