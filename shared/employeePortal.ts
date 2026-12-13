export type EmployeePortalAccount = {
  state: 'not-invited' | 'invited' | 'active' | 'disabled';
  email?: string;
  invitationCode?: string;
};

export type EmployeePortalSession = {
  code: string;
  name: string;
  title: string;
  department: string;
};
