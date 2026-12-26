import { Link } from 'react-router-dom';

import classes from './SectionHeadline.module.css';

interface Props {
  title: string;
  link: string;
}

export const SectionHeadline = (props: Props): JSX.Element => {
  return (
    <h2 className={classes.SectionHeadline}>
      <Link to={props.link}>{props.title}</Link>
    </h2>
  );
};
