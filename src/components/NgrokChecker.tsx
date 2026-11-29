import React from 'react';

interface NgrokCheckerProps {
  children: React.ReactNode;
}

const NgrokChecker: React.FC<NgrokCheckerProps> = ({ children }) => {
  return <>{children}</>;
};

export default NgrokChecker;
