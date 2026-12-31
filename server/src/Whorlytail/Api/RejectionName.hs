-- The wire name of each refusal that carries nothing but its reason.
module Whorlytail.Api.RejectionName
  ( signUpRejectionName,
    logInRejectionName,
    completePasswordResetRejectionName,
    verifyEmailRejectionName,
    changePasswordRejectionName,
    requestEmailChangeRejectionName,
    setAccountTimeZoneRejectionName,
    createPlanRejectionName,
    renamePlanRejectionName,
    setPlanTimeZoneRejectionName,
    clearPlanTimeZoneRejectionName,
    setPlanAccentRejectionName,
    clearPlanAccentRejectionName,
    deletePlanRejectionName,
  )
where

import Whorlytail.Accounts.Types
import Whorlytail.Wire.Rejection (WireRejectionName (..))

signUpRejectionName :: SignUpRejection -> WireRejectionName
signUpRejectionName rejection = case rejection of
  InviteInvalid -> WireInviteInvalid
  UsernameInvalid -> WireUsernameInvalid
  UsernameTaken -> WireUsernameTaken
  TimeZoneInvalid -> WireTimeZoneInvalid
  SignUpPasswordRejected password -> passwordRejectionName password

logInRejectionName :: LogInRejection -> WireRejectionName
logInRejectionName InvalidCredentials = WireInvalidCredentials

completePasswordResetRejectionName :: CompletePasswordResetRejection -> WireRejectionName
completePasswordResetRejectionName rejection = case rejection of
  ResetTokenInvalid -> WireResetTokenInvalid
  ResetPasswordRejected password -> passwordRejectionName password

verifyEmailRejectionName :: VerifyEmailRejection -> WireRejectionName
verifyEmailRejectionName EmailTokenInvalid = WireEmailTokenInvalid

changePasswordRejectionName :: ChangePasswordRejection -> WireRejectionName
changePasswordRejectionName rejection = case rejection of
  CurrentPasswordWrong -> WireCurrentPasswordWrong
  NewPasswordRejected password -> passwordRejectionName password

requestEmailChangeRejectionName :: RequestEmailChangeRejection -> WireRejectionName
requestEmailChangeRejectionName rejection = case rejection of
  EmailAddressRejected EmailMalformed -> WireEmailMalformed
  EmailAddressRejected EmailTooLong -> WireEmailTooLong
  EmailAddressTaken -> WireEmailAddressTaken

setAccountTimeZoneRejectionName :: SetAccountTimeZoneRejection -> WireRejectionName
setAccountTimeZoneRejectionName AccountTimeZoneInvalid = WireTimeZoneInvalid

createPlanRejectionName :: CreatePlanRejection -> WireRejectionName
createPlanRejectionName PlanIdTaken = WirePlanIdTaken

renamePlanRejectionName :: RenamePlanRejection -> WireRejectionName
renamePlanRejectionName UnknownPlan = WireUnknownPlan

setPlanTimeZoneRejectionName :: SetPlanTimeZoneRejection -> WireRejectionName
setPlanTimeZoneRejectionName rejection = case rejection of
  PlanTimeZoneInvalid -> WireTimeZoneInvalid
  PlanTimeZoneUnknownPlan -> WireUnknownPlan

clearPlanTimeZoneRejectionName :: ClearPlanTimeZoneRejection -> WireRejectionName
clearPlanTimeZoneRejectionName ClearPlanTimeZoneUnknownPlan = WireUnknownPlan

setPlanAccentRejectionName :: SetPlanAccentRejection -> WireRejectionName
setPlanAccentRejectionName PlanAccentUnknownPlan = WireUnknownPlan

clearPlanAccentRejectionName :: ClearPlanAccentRejection -> WireRejectionName
clearPlanAccentRejectionName ClearPlanAccentUnknownPlan = WireUnknownPlan

deletePlanRejectionName :: DeletePlanRejection -> WireRejectionName
deletePlanRejectionName DeletePlanUnknownPlan = WireUnknownPlan

passwordRejectionName :: PasswordRejection -> WireRejectionName
passwordRejectionName rejection = case rejection of
  PasswordTooShort -> WirePasswordTooShort
  PasswordTooLong -> WirePasswordTooLong
