import { Fragment } from 'react';
import { Link } from 'react-router-dom';

import classes from './ActionButton.module.css';
import { Icon } from '../..';

interface Props {
  name: string;
  icon: string;
  link?: string;
  handler?: () => void;
}

export const ActionButton = (props: Props): JSX.Element => {
  const body = (
    <Fragment>
      <div className={classes.ActionButtonIcon}>
        <Icon icon={props.icon} />
      </div>
      <div className={classes.ActionButtonName}>{props.name}</div>
    </Fragment>
  );

  if (props.link) {
    return (
      <Link to={props.link} className={classes.ActionButton}>
        {body}
      </Link>
    );
  } else if (props.handler) {
    return (
      <button
        type="button"
        className={classes.ActionButton}
        onClick={props.handler}
      >
        {body}
      </button>
    );
  } else {
    return <div className={classes.ActionButton}>{body}</div>;
  }
};
