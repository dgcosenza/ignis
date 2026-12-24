import { ReactNode } from 'react';
import classes from './Layout.module.css';

interface ComponentProps {
  children: ReactNode;
  as?: 'div' | 'main';
}

export const Container = ({
  children,
  as = 'main',
}: ComponentProps): JSX.Element => {
  const Tag = as;
  return <Tag className={classes.Container}>{children}</Tag>;
};
