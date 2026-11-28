export const list = () => prisma.user.findMany();
