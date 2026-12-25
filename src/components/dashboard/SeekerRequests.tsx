"use client";
import {useAppContext} from "@/context/AppContext";
import {useServiceRequests} from "@/hooks/useServiceRequests";
import BookingList from "@/components/booking/BookingList";
export default function SeekerRequests(){
 const {user}=useAppContext();const model=useServiceRequests({userId:user?.id,role:user?.role});
 return <BookingList {...model} provider={false}/>;
}
