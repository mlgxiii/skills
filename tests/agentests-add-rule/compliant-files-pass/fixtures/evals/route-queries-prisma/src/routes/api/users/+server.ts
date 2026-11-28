export const GET = async () => json(await prisma.user.findMany());
