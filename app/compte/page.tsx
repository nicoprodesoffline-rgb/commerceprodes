import AccountPage from "./[...page]/page";
export { metadata } from "./[...page]/page";
export default function Page() { return <AccountPage params={Promise.resolve({})} />; }
