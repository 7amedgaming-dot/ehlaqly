/** Where each system lives. A signed-in user is always sent to their own. */
export const HOME_OF = { customer: '/', barber: '/barber', admin: '/admin' } as const;
