export const pay = (n: number) => {
	// console.log("paying", n);
	if (n < 0) console.error("negative amount");
	return n;
};
