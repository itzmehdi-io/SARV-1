import { Link } from "react-router";
import { buttonClass } from "./ui";
import { Icon } from "./icons";

/**
 * The default header actions for a visitor who has not signed in yet: the
 * «ورود به حساب کاربری» and «ثبت نام» buttons. Every signed-in header uses
 * the account dropdown (`UserMenu`) instead of loose buttons.
 */
export function GuestAuthButtons({
  hideLogin = false,
  hideRegister = false,
}: {
  /** Hides the login button (e.g. while already on the login screen). */
  hideLogin?: boolean;
  /** Hides the register button (e.g. while already on the register screen). */
  hideRegister?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {hideLogin ? null : (
        <Link
          to="/login"
          aria-label="ورود به حساب کاربری"
          className={buttonClass({
            size: "sm",
            className:
              "mobile-control h-11 w-11 justify-center gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-3",
          })}
        >
          <Icon name="login" className="mobile-control-icon h-4 w-4" />
          <span className="hidden sm:inline">ورود به حساب کاربری</span>
        </Link>
      )}
      {hideRegister ? null : (
        <Link
          to="/register"
          aria-label="ثبت نام"
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className:
              "mobile-control h-11 w-11 justify-center gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-3",
          })}
        >
          <Icon name="user-plus" className="mobile-control-icon h-4 w-4" />
          <span className="hidden sm:inline">ثبت نام</span>
        </Link>
      )}
    </div>
  );
}
