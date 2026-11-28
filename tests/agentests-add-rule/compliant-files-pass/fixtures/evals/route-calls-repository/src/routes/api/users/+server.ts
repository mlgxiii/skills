export const GET = async () => json(await usersRepo.list());
