"use client"

import { useSyncExternalStore } from "react"
import {
  BellIcon,
  CreditCardIcon,
  LogOutIcon,
  MoreVerticalIcon,
  UserCircleIcon,
} from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

type NavUserData = {
  name: string
  email: string
  photoUrl: string
}

type StoredUserData = {
  name: string
  email: string
  photoUrl?: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isStoredUserData(value: unknown): value is StoredUserData {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.email === "string" &&
    (value.photoUrl === undefined ||
      value.photoUrl === null ||
      typeof value.photoUrl === "string")
  )
}

function subscribeStoredUser(onChange: () => void) {
  window.addEventListener("storage", onChange)
  return () => window.removeEventListener("storage", onChange)
}

function readStoredUser() {
  try { return localStorage.getItem("user") } catch { return null }
}

export function NavUser({
  user,
}: {
  user: NavUserData
}) {
  const { isMobile } = useSidebar()

  const storedUser = useSyncExternalStore(subscribeStoredUser, readStoredUser, () => null)
  let currentUser = user
  if (storedUser) {
    try {
      const parsedUser: unknown = JSON.parse(storedUser)
      if (isStoredUserData(parsedUser)) {
        currentUser = { name: parsedUser.name, email: parsedUser.email, photoUrl: parsedUser.photoUrl ?? "" }
      }
    } catch {
      // Keep the authenticated fallback when browser storage is invalid.
    }
  }

  async function handleLogout() {
    await fetch("/api/logout", {
      method: "POST",
    })
    localStorage.removeItem("user")
    window.location.href = "/login"
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-background data-[state=open]:text-background-foreground"
            >
              <Avatar className="h-10 w-10 rounded-lg bg-contain">
                <AvatarImage
                  src={currentUser.photoUrl || undefined}
                  alt={currentUser.name}
                />
                <AvatarFallback className="rounded-lg">
                  {currentUser.name?.charAt(0) ?? "U"}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{currentUser.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {currentUser.email}
                </span>
              </div>
              <MoreVerticalIcon className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-10 w-10 rounded-lg">
                  <AvatarImage
                    src={currentUser.photoUrl || undefined}
                    alt={user.name}
                  />
                  <AvatarFallback className="rounded-lg">
                    {currentUser.name?.charAt(0) ?? "U"}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{currentUser.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {currentUser.email}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem>
                <UserCircleIcon />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem>
                <CreditCardIcon />
                Billing
              </DropdownMenuItem>
              <DropdownMenuItem>
                <BellIcon />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout}>
              <LogOutIcon />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
