import { campusDirections, useCampus } from '../data/campusDirections';
import { useSchool } from '../data/schoolLevel';

/** Walking directions to a class, for a college student who asked for them. */
export function DirectionsLink({ place, title }: { place: string; title: string }) {
  const campus = useCampus();
  const url = useSchool().level === 'college' ? campusDirections(campus, place) : null;
  if (!url) return null;
  return <a className="directions-link" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${title}, opens Google Maps`}>Directions</a>;
}
