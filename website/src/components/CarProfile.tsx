import Image from "next/image";

export default function CarProfile({ model }: { model: string }) {
  return (
    <div className="car-profile" aria-hidden>
      <Image src={`/workshop/${model}-profile.webp`} alt="" fill unoptimized />
    </div>
  );
}
